(() => {
  "use strict";

  const pages = [...document.querySelectorAll("#notes details")];
  const shuffle = document.querySelector(".shuffle");
  const hashPage = () => pages.find(page => "#" + page.id === location.hash);
  let last = hashPage();
  function openPage(page, focus) {
    for (const note of pages) note.open = note === page;
    if (focus) page.querySelector("summary").focus({preventScroll: true});
    page.scrollIntoView({block: "start"});
    last = page;
  }
  shuffle.addEventListener("click", () => {
    const other = pages.filter(p => p !== last && !p.open);
    const page = other[Math.floor(Math.random() * other.length)];
    history.pushState(null, "", "#" + page.id);
    openPage(page, true);
  });
  for (const page of pages) {
    page.addEventListener("toggle", () => {
      if (page.open) {
        last = page;
        if (location.hash !== "#" + page.id) history.replaceState(null, "", "#" + page.id);
      } else if (hashPage() === page) {
        history.replaceState(null, "", "#notes");
      }
    });
  }
  if (last) openPage(last, false);
  window.addEventListener("hashchange", () => {
    if (hashPage()) openPage(hashPage(), false);
  });

  // Small, directly manipulable sketches on graph paper.
  const ink = "#113f37", red = "#bc4c2d", blue = "#24677c";
  const tau = 2 * Math.PI;
  function path(ctx, d, color, width = 2) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke(new Path2D(d));
  }
  function point(ctx, x, y, color, r = 8) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.fill();
  }
  function arrow(ctx, x, y, u, v, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(v - y, u - x));
    const l = Math.hypot(u - x, v - y);
    path(ctx, "M0 0 L" + l + " 0l-20 -9m1 17 19-8", color, 4);
    ctx.restore();
  }
  function label(ctx, text, x, y, color) {
    ctx.font = "italic 38px Georgia, serif";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function waves(ctx, t) {
    const distance = 114 + t * 80;
    ctx.save();
    ctx.translate(400, 202);
    ctx.rotate(-.125);
    for (const dir of [-1, 1]) {
      const x = dir * distance;
      const color = dir < 0 ? blue : ink;
      for (let i = 0; i < 10; i++) {
        const r = 15 + 32 * i;
        ctx.globalAlpha = 1 - i / 10;
        ctx.beginPath();
        ctx.ellipse(x, 0, r, r * .78, 0, 0, tau);
        ctx.strokeStyle = color;
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.globalAlpha *= .38;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.ellipse(x - 2, 2, r + 6, r * .78 + 4, .01, .34, tau - .36);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      point(ctx, x, 0, red, 9);
      label(ctx, dir < 0 ? "A" : "B", x - 12, -33, ink);
    }
    ctx.setLineDash([6, 10]);
    path(ctx, "M0 -169V169", red, 2.5);
    point(ctx, 0, 0, red, 5);
    ctx.restore();
  }

  function shear(ctx, t) {
    const d = Math.round(110 + t * 150);
    ctx.save();
    ctx.translate(326, 295);
    // A horizontal shear keeps the base and height unchanged.
    ctx.setLineDash([7, 8]);
    path(ctx, "M0 0v-184h184V0", "#65796c", 2.3);
    ctx.setLineDash([]);
    ctx.save();
    ctx.transform(1, 0, -d / 184, 1, 0, 0);
    ctx.fillStyle = "#57908835";
    ctx.fillRect(0, -184, 184, 184);
    for (let i = -5; i <= 5; i++) {
      const v = i * 92;
      path(ctx, "M" + v + " -400V180", "#2670663c", 1.8);
    }
    path(ctx, "M0 -184H184V0", ink, 3.6);
    ctx.restore();
    path(ctx, "M-286 0H424M0 73V-257", "#3c5c53", 2);
    arrow(ctx, 0, 0, 184, 0, red);
    arrow(ctx, 0, 0, d, -184, blue);
    label(ctx, "i", 194, 32, red);
    label(ctx, "j", d - 8, -207, blue);
    label(ctx, "1", -34, -83, ink);
    label(ctx, "1", 88, 40, ink);
    point(ctx, 0, 0, ink, 6);
    ctx.restore();
  }

  // Keep the same random choices as the point positions change.
  let seed = 134;
  const choices = Float32Array.from({length: 50000}, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  });
  function fern(ctx, t) {
    let x = 0, y = 0;
    const theta = .047 + t * .063;
    const a = .851 * Math.cos(theta), b = .851 * Math.sin(theta);
    const points = new Float32Array(choices.length * 2);
    const angle = .78 - t * .25;
    const co = Math.cos(angle), si = Math.sin(angle);
    let left = 0, right = 0, top = 0, bottom = 0, i = 0;
    for (const r of choices) {
      if (r < .01) [x, y] = [0, .16 * y];
      else if (r < .86) [x, y] = [a * x + b * y, a * y - b * x + 1.6];
      else if (r < .93) [x, y] = [.20 * x - .26 * y, .23 * x + .22 * y + 1.6];
      else [x, y] = [-.15 * x + .28 * y, .26 * x + .24 * y + .44];
      const u = co * x + si * y, v = si * x - co * y;
      left = Math.min(left, u); right = Math.max(right, u);
      top = Math.min(top, v); bottom = Math.max(bottom, v);
      points[i++] = u;
      points[i++] = v;
    }
    const scale = Math.min(640 / (right - left), 348 / (bottom - top));
    const ox = 400 - (left + right) * scale / 2, oy = 200 - (top + bottom) * scale / 2;
    ctx.fillStyle = "#22573bc9";
    for (let j = 0; j < points.length; j += 2) {
      ctx.fillRect(ox + points[j] * scale, oy + points[j + 1] * scale, 1.9, 1.9);
    }
  }

  for (const [id, paint] of [["waves", waves], ["shear", shear], ["fractal", fern]]) {
    const canvas = document.getElementById(id);
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    const link = canvas.closest("a");
    let frame, lastPaint = 0, value = 0, goal = 0;
    function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      paint(ctx, value);
    }
    function tick(now) {
      frame = 0;
      if (document.documentElement.classList.contains("still")) goal = value = 0;
      if (now - lastPaint > 30) {
        value += (goal - value) * .28;
        if (Math.abs(goal - value) < .012) value = goal;
        lastPaint = now;
        draw();
      }
      if (value !== goal) frame = requestAnimationFrame(tick);
    }
    function change(t) {
      goal = t;
      if (!frame) frame = requestAnimationFrame(tick);
    }
    link.addEventListener("pointermove", e => {
      const r = canvas.getBoundingClientRect();
      change((e.clientX - r.left) / r.width * 2 - 1);
    });
    link.addEventListener("pointerleave", () => change(0));
    link.addEventListener("focus", () => change(.5));
    link.addEventListener("blur", () => change(0));
    draw();
    canvas.parentNode.classList.add("drawn");
  }
})();
