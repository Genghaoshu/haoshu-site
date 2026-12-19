(() => {
  "use strict";
  const home = document.querySelector("#home");
  const scenery = document.querySelector("#scenery");
  const photos = Array.from(scenery.children);
  const motion = document.querySelector("#motionToggle");
  const weather = document.querySelector("#weather").getContext("2d");
  const touch = document.querySelector("#touch").getContext("2d");
  const prefersStill = matchMedia("(prefers-reduced-motion: reduce)");
  const titles = ["雨林晨雾", "蓝蝶听雨", "夜河流萤"];
  const tau = 2 * Math.PI;
  const random = (a, b) => a + Math.random() * (b - a);
  const root = document.documentElement;
  let scene = 0, target = 0, paused = prefersStill.matches, visible = true;
  let width, height, viewWidth, viewHeight, pictureWidth, pictureHeight, originX, originY, photoHeight;
  let offsetX = 0, offsetY = 0;
  let time = 0, previous = 0, frameId;
  let drops = [], lights = [], ripples = [], sparks = [];
  const pointer = { x: 0, y: 0, followX: 0, followY: 0, present: false, onLink: false };

  function prepare(photo) {
    if (!photo.src) photo.src = photo.dataset.src;
    return photo.decode();
  }

  async function switchScene(direction) {
    const next = target = (target + direction + photos.length) % photos.length;
    try {
      await prepare(photos[next]);
    } catch {
      if (next === target) {
        document.querySelector("#sceneTitle").textContent = "加载失败，请重试";
        target = scene;
        photos[next].removeAttribute("src");
      }
      return;
    }
    if (next !== target) return;
    scene = next;
    photos.forEach((photo, i) => photo.classList.toggle("visible", i === scene));
    document.querySelector("#sceneNumber").textContent = String(scene + 1).padStart(2, "0");
    document.querySelector("#sceneTitle").textContent = titles[scene];
    home.style.setProperty("--progress", scene * 100 + "%");
    setProjection();
    seedWeather();
    window.dispatchEvent(new CustomEvent("forest:scenechange", {detail: {scene, photo: photos[scene]}}));
  }

  document.querySelector(".previous").addEventListener("click", () => switchScene(-1));
  document.querySelector(".next").addEventListener("click", () => switchScene(1));
  document.querySelector(".gallery").addEventListener("keydown", event => {
    if (event.key === "ArrowLeft") switchScene(-1);
    if (event.key === "ArrowRight") switchScene(1);
  });
  // Give first paint priority over the other two scenes.
  window.addEventListener("load", () => {
    if (!navigator.connection?.saveData) {
      for (const img of photos.slice(1)) {
        img.fetchPriority = "low";
        if (!img.src) img.src = img.dataset.src;
      }
    }
  });

  function sizeCanvas(ctx, w, h) {
    const ratio = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(3600000 / (w * h)));
    ctx.canvas.width = Math.round(w * ratio);
    ctx.canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  // Recreate object-fit: cover in CSS pixels so that drops start at leaf tips
  // and land on the river even when the photo is cropped on narrow screens.
  function setProjection() {
    const position = getComputedStyle(photos[scene]).objectPosition.split(" ").map(parseFloat);
    photoHeight = photos[scene].offsetHeight;
    const scale = Math.max(width / 1672, photoHeight / 941) * 1.035;
    pictureWidth = 1672 * scale;
    pictureHeight = 941 * scale;
    originX = (width * 1.035 - pictureWidth) * position[0] / 100 - width * .0175;
    originY = (photoHeight * 1.035 - pictureHeight) * position[1] / 100 - height * .0175;
  }

  function seedWeather() {
    const count = Math.min(290, Math.max(54, width * height / 6100));
    drops = Array.from({length: Math.round(count * [1, .8, .23][scene])}, () => ({
      x: random(0, width), y: random(0, height), z: Math.random()
    }));
    const n = scene === 2 ? 46 : 16;
    lights = Array.from({length: width < 660 ? n / 2 : n}, () => ({
      x: random(.04, .98) * width, y: random(.12, .86) * height,
      phase: random(0, tau), speed: random(.55, 1.55), size: random(.8, 2.4)
    }));
  }

  function resize() {
    width = home.clientWidth;
    height = home.clientHeight;
    viewWidth = root.clientWidth;
    viewHeight = innerHeight;
    sizeCanvas(weather, width, height);
    sizeCanvas(touch, root.clientWidth, viewHeight);
    setProjection();
    seedWeather();
  }

  // Convert the viewport point into the photograph's unrotated coordinate system.
  function localPoint(x, y) {
    const bounds = home.getBoundingClientRect();
    const dx = x - bounds.left - bounds.width / 2;
    const dy = y - bounds.top - bounds.height / 2;
    const rotation = new DOMMatrixReadOnly(getComputedStyle(home.parentElement).transform);
    return {
      x: width / 2 + rotation.a * dx + rotation.b * dy,
      y: height / 2 + rotation.c * dx + rotation.d * dy
    };
  }

  function glow(ctx, x, y, radius, color) {
    const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, color);
    light.addColorStop(1, "transparent");
    ctx.fillStyle = light;
    ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }

  function bead(ctx, x, y, r, stretch = 1) {
    ctx.fillStyle = "#c3f8ed85";
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * stretch, 0, 0, tau);
    ctx.fill();
    ctx.fillStyle = "#f5fff9";
    ctx.beginPath();
    ctx.arc(x - r * .19, y + r * stretch * .43, r * .44, 0, tau);
    ctx.fill();
  }

  function surfaceRing(x, y, age, size) {
    weather.lineWidth = .85;
    for (let i = 0; i < 2; i++) {
      const t = age - .17 * i;
      if (t <= 0 || t > 1) continue;
      const rx = size * (1 - (1 - t) ** 2);
      weather.globalAlpha = (1 - t) * (i ? .38 : .64);
      weather.beginPath();
      weather.ellipse(x, y, rx, rx * .145, 0, 0, tau);
      weather.strokeStyle = "#dff9e4";
      weather.stroke();
    }
    weather.globalAlpha = 1;
  }

  function river() {
    // x positions and heights in the original photographs.
    if (scene !== 1) {
      for (let i = 0; i < 15; i++) {
        const cycle = time * .54 + i * .68;
        const birth = Math.floor(cycle) * 85 + i;
        const x = .18 + .35 * (.5 + .5 * Math.sin(birth * 9.12));
        const y = .72 + .26 * (.5 + .5 * Math.cos(birth * 5.89));
        surfaceRing(pictureWidth * x, pictureHeight * y, cycle % 1, (y - .61) * 120);
      }
    }

    const tips = [
      [[.542, .83, .943], [.637, .82, 1.1], [.947, .82, 1.2]],
      [[.474, .89, 1.2], [.597, .76, 1.17], [.88, .29, 1.25]],
      [[.841, .18, 1.1], [.582, .92, 1.1]]
    ][scene];
    tips.forEach(([u, v, water], i) => {
      const age = (time + 1.13 * i) % (3.35 + i * .63);
      const t = Math.max(0, age - 1.2);
      const y = v * pictureHeight + 1150 * t * t;
      const land = Math.sqrt((water - v) * pictureHeight / 1150);
      if (t < land) {
        bead(weather, u * pictureWidth, y, Math.min(2.9, .4 + 2 * age), 1.32 + t * 4);
      } else if (water < 1) {
        surfaceRing(u * pictureWidth, water * pictureHeight, (t - land) / 1.8, 72);
      }
    });
  }

  function atmosphere(dt) {
    // Hold the scene still while the fog layer is being written on so the
    // blurred fog backdrop and the revealed photograph stay in register.
    if (!root.classList.contains("mist-on")) {
      const x = pointer.present && pointer.custom ? pointer.local.x / width - .5 : 0;
      const y = pointer.present && pointer.custom ? pointer.local.y / height - .5 : 0;
      const easing = 1 - Math.exp(-dt * 4);
      offsetX += (x * -Math.min(width * .023, 36) - offsetX) * easing;
      offsetY += (y * -Math.min(height * .022, 25) - offsetY) * easing;
      scenery.style.transform = "translate3d(" + offsetX.toFixed(2) + "px," + offsetY.toFixed(2) + "px,0) scale(1.035)";
    }
    weather.clearRect(0, 0, width, height);
    weather.save();
    weather.translate(originX + offsetX, originY + offsetY);
    river();
    // Thin low mist above the water.
    if (scene !== 1) {
      weather.save();
      weather.scale(1, .23);
      for (let i = 0; i < 3; i++) {
        const drift = .092 * Math.sin(time * .22 + i * 1.7);
        const x = (.38 + i * .12 + drift) * pictureWidth;
        const y = (.66 - i * .025 + .012 * Math.sin(time * .44 + i)) * pictureHeight;
        glow(weather, x, y / .23, pictureWidth * .16, scene === 2 ? "#b7f9ff28" : "#edffda26");
      }
      weather.restore();
    }
    weather.restore();

    const wind = Math.sin(time * .62) * .027 - .056;
    weather.strokeStyle = "#e6fff7";
    for (const drop of drops) {
      const speed = 340 + 720 * drop.z;
      drop.x += dt * speed * wind;
      drop.y += dt * speed;
      if (drop.y > height + 36 || drop.x < -15) {
        drop.y = -random(1, 70);
        drop.x = random(0, width + 38);
      }
      const length = 6 + drop.z * drop.z * 25;
      weather.globalAlpha = .08 + drop.z * .21;
      weather.lineWidth = .48 + drop.z * .72;
      weather.beginPath();
      weather.moveTo(drop.x, drop.y);
      weather.lineTo(drop.x + length * wind, drop.y + length);
      weather.stroke();
    }
    for (const light of lights) {
      const t = time * light.speed + light.phase;
      const x = light.x + 24 * Math.sin(t * .61);
      const y = light.y + 16 * Math.cos(t * .88);
      const strength = (.5 + .5 * Math.sin(t)) ** 2;
      weather.globalAlpha = strength * (scene === 2 ? .98 : .7);
      glow(weather, x, y, light.size * 8, "#dbff75b8");
      weather.beginPath();
      weather.arc(x, y, light.size * .72, 0, tau);
      weather.fillStyle = "#fffeba";
      weather.fill();
    }
    weather.globalAlpha = 1;
  }

  const controls = "a,button,label,input,textarea,summary,select";
  function move(event) {
    if (paused || event.pointerType === "touch") return;
    const x = event.clientX, y = event.clientY;
    if (!pointer.present) {
      pointer.followX = pointer.x = x;
      pointer.followY = pointer.y = y;
    }
    const distance = Math.hypot(x - pointer.x, y - pointer.y);
    pointer.present = true;
    pointer.onLink = !!event.target.closest(controls);
    pointer.custom = !root.classList.contains("mist-on") && !pointer.onLink && !!event.target.closest("#home");
    if (pointer.custom) pointer.local = localPoint(x, y);
    root.classList.toggle("has-pointer", pointer.custom);
    if (distance > 3 && pointer.custom && sparks.length < 58) {
      sparks.push({x, y, vx: random(-12, 12), vy: random(-15, 2), size: random(.85, 2.25), age: 0});
    }
    pointer.x = x;
    pointer.y = y;
    requestFrame();
  }

  function splash(event) {
    if (paused || event.target.closest(controls) || event.button !== 0) return;
    const x = event.clientX, y = event.clientY;
    const inPhoto = !!event.target.closest("#home");
    if (inPhoto && root.classList.contains("mist-on")) return;
    ripples.push({x, y, scroll: scrollY, local: inPhoto ? localPoint(x, y) : null, age: 0});
    if (ripples.length > 5) ripples.shift();
    if (!inPhoto) return requestFrame();
    for (let i = 0; i < 13; i++) {
      const angle = random(0, tau);
      const speed = random(70, 205);
      sparks.push({x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 90,
        size: random(1.1, 3.2), age: 0, water: true});
    }
    requestFrame();
  }

  // Redraw a thin annulus at a slightly different magnification. The moving
  // crest bends the light from the actual forest, leaving text untouched.
  function refract(x, y, radius, strength) {
    const photo = photos[scene];
    if (!photo.naturalWidth || (photoHeight < height && y + radius > photoHeight * .74)) return;
    weather.save();
    weather.beginPath();
    weather.arc(x, y, radius + 4, 0, tau);
    weather.arc(x, y, Math.max(0, radius - 5), 0, tau, true);
    weather.clip("evenodd");
    weather.translate(x, y);
    const stretch = 1 + strength * .105;
    weather.scale(stretch, stretch);
    weather.drawImage(photo, originX + offsetX - x, originY + offsetY - y, pictureWidth, pictureHeight);
    weather.restore();
  }

  function drawRipples(dt) {
    ripples = ripples.filter(r => r.age < 1.4);
    for (const ripple of ripples) {
      ripple.age += dt;
      const x = ripple.x, y = ripple.y + ripple.scroll - scrollY;
      for (let i = 0; i < 3; i++) {
        const t = (ripple.age - i * .125) / 1.12;
        if (t <= 0 || t >= 1) continue;
        const strength = (1 - t) ** 1.5;
        const radius = 6 + (ripple.local ? Math.min(118, width * .23) : 52) * (1 - (1 - t) ** 1.6);
        if (i === 0 && ripple.local && visible) refract(ripple.local.x, ripple.local.y, radius, strength);
        touch.globalAlpha = strength * (1 - .2 * i);
        touch.beginPath();
        touch.arc(x, y, radius, 0, tau);
        touch.strokeStyle = ripple.local ? "#053a376b" : "#153d3412";
        touch.lineWidth = 4.5;
        touch.stroke();
        touch.strokeStyle = ripple.local ? "#c9ffec" : "#15523d70";
        touch.lineWidth = 1.6;
        touch.stroke();
        touch.beginPath();
        touch.arc(x, y, radius + 3, Math.PI, Math.PI * 1.8);
        touch.lineWidth = 1;
        touch.stroke();
      }
    }
    sparks = sparks.filter(s => s.age < .64);
    for (const s of sparks) {
      s.age += dt;
      const fade = Math.max(0, 1 - s.age / .64);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      touch.globalAlpha = fade;
      if (s.water) {
        s.vy += 570 * dt;
        bead(touch, s.x, s.y, s.size * Math.sqrt(fade), 1.15);
      } else {
        glow(touch, s.x, s.y, s.size * 6, "#c3ff9e86");
        touch.beginPath();
        touch.arc(s.x, s.y, s.size * fade, 0, tau);
        touch.fillStyle = "#e5ffd2";
        touch.fill();
      }
    }
    touch.globalAlpha = 1;
  }

  function cursor(dt) {
    const p = pointer;
    const lag = 1 - Math.exp(-dt * 16);
    p.followX += (p.x - p.followX) * lag;
    p.followY += (p.y - p.followY) * lag;
    if (p.custom) glow(touch, p.followX, p.followY, 100, "#cbff9940");
    if (p.custom) {
      touch.strokeStyle = "#edffe5cd";
      touch.lineWidth = 1.1;
      touch.beginPath();
      touch.arc(p.followX, p.followY, 15, 0, tau);
      touch.stroke();
      touch.beginPath();
      touch.arc(p.x, p.y, 3, 0, tau);
      touch.fillStyle = "#f9ffda";
      touch.fill();
    }
  }

  function requestFrame() {
    if (!paused && !frameId && !document.hidden) frameId = requestAnimationFrame(frame);
  }

  function frame(now) {
    frameId = 0;
    const dt = Math.min((now - previous) * .001, .05);
    previous = now;
    time += dt;
    if (visible) atmosphere(dt);
    touch.clearRect(0, 0, viewWidth, viewHeight);
    drawRipples(dt);
    if (pointer.present) cursor(dt);
    const moving = Math.hypot(pointer.x - pointer.followX, pointer.y - pointer.followY) > .1;
    if (visible || ripples.length || sparks.length || (pointer.present && moving)) requestFrame();
  }

  function setMotion(still) {
    paused = still;
    root.classList.remove("has-pointer");
    root.classList.toggle("still", paused);
    root.classList.toggle("resume", !paused);
    motion.title = paused ? "开启动效" : "暂停动效";
    motion.setAttribute("aria-label", motion.title);
    if (paused) {
      cancelAnimationFrame(frameId);
      frameId = 0;
      pointer.present = false;
      ripples = [];
      sparks = [];
      offsetX = offsetY = 0;
      scenery.style.transform = "";
      weather.clearRect(0, 0, width, height);
      touch.clearRect(0, 0, viewWidth, viewHeight);
    } else {
      requestFrame();
    }
  }

  function hidePointer() {
    pointer.present = false;
    root.classList.remove("has-pointer");
    requestFrame();
  }
  document.addEventListener("pointermove", move, {passive: true});
  document.addEventListener("pointerout", event => { if (!event.relatedTarget) hidePointer(); });
  window.addEventListener("blur", hidePointer);
  window.addEventListener("scroll", hidePointer, {passive: true});
  let gesture;
  document.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch") return splash(event);
    if (event.isPrimary && !event.target.closest(controls) && !(root.classList.contains("mist-on") && home.contains(event.target))) {
      gesture = {id: event.pointerId, x: event.clientX, y: event.clientY, hero: home.contains(event.target)};
    } else gesture = null;
  }, {passive: true});
  // Let the browser handle vertical scrolling and pinch zoom. A horizontal
  // swipe changes scenes, while a tap makes a ripple at the point of contact.
  document.addEventListener("pointercancel", () => { gesture = null; });
  document.addEventListener("pointerup", event => {
    if (event.pointerId !== gesture?.id) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (gesture.hero && Math.abs(dx) > Math.max(50, Math.abs(dy) * 1.6)) {
      switchScene(dx < 0 ? 1 : -1);
    } else if (Math.hypot(dx, dy) < 13) splash(event);
    gesture = null;
  }, {passive: true});
  motion.addEventListener("click", () => setMotion(!paused));
  prefersStill.addEventListener("change", event => setMotion(event.matches));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      cancelAnimationFrame(frameId);
      frameId = 0;
      hidePointer();
    } else requestFrame();
  });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    requestFrame();
  }).observe(home);
  // Minimal bridge for the optional mist-glass layer (mist.js). Nothing here
  // runs unless the visitor explicitly opens the fog.
  window.haoshuForest = {
    get scene() { return scene; },
    get photo() { return photos[scene]; },
    view() { return {width, height, pictureWidth, pictureHeight, originX, originY, offsetX, offsetY}; },
    settle() {
      offsetX = offsetY = 0;
      scenery.style.transform = "";
      pointer.custom = false;
      root.classList.remove("has-pointer");
    }
  };
  window.addEventListener("resize", resize);
  new ResizeObserver(resize).observe(home);
  resize();
  setMotion(paused);
})();
