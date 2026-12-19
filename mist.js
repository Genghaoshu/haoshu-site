(() => {
  "use strict";
  const home = document.querySelector("#home");
  const canvas = document.querySelector("#frost");
  const toggle = document.querySelector("#mistToggle");
  const label = document.querySelector("#mistLabel");
  const hint = document.querySelector("#mistHint");
  const status = document.querySelector("#mistStatus");
  const ambience = document.querySelector(".ambience");
  const forest = window.haoshuForest;
  if (!home || !canvas || !toggle || !label || !forest) return;
  const ctx = canvas.getContext("2d");
  const root = document.documentElement;
  const tau = 2 * Math.PI;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const FADE_IN = 1.25, FADE_OUT = .3, REFOG_TAU = 20, DECAY_STEP = 110, MASK_BUDGET = 240000;

  const text = {
    enterLabel: toggle.dataset.enterLabel || "起雾",
    exitLabel: toggle.dataset.exitLabel || "退雾",
    enterTitle: toggle.dataset.enterTitle || "起雾",
    exitTitle: toggle.dataset.exitTitle || "退雾",
    canvasLabel: toggle.dataset.canvasLabel || "",
    onStatus: toggle.dataset.onStatus || "",
    offStatus: toggle.dataset.offStatus || ""
  };

  let mode = "off"; // off | on | leaving
  let width = 0, height = 0, fw = 0, fh = 0, scale = 1;
  let fogBase = null, mask = null, mctx = null, mw = 0, mh = 0;
  let brushSprite = null, dropRound = null, dropLong = null, grainTile = null;
  let brushRadius = 9;
  let fogLevel = 0, fadeFrom = 0, fadeStart = 0, fadeDur = 0;
  let frameId = 0, lastFrame = 0, lastDecay = 0;
  let needsRender = false, hasCleared = false, frozen = false;
  let stroke = null, builtScene = -1;
  const ring = {x: 0, y: 0, visible: false};
  const instantMotion = () => root.classList.contains("still");

  function seedRandom(seed) {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function roundedRect(g, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + rr, y);
    g.arcTo(x + w, y, x + w, y + h, rr);
    g.arcTo(x + w, y + h, x, y + h, rr);
    g.arcTo(x, y + h, x, y, rr);
    g.arcTo(x, y, x + w, y, rr);
    g.closePath();
  }

  // ---- Fog sprites and frosted glass artwork -------------------------------

  function paintDropShape(g, r) {
    let grad = g.createRadialGradient(r * .16, r * .2, r * .2, r * .16, r * .2, r * 1.3);
    grad.addColorStop(0, "rgba(3,24,19,.36)");
    grad.addColorStop(.55, "rgba(3,24,19,.13)");
    grad.addColorStop(1, "rgba(3,24,19,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(r * .16, r * .2, r * 1.3, 0, tau);
    g.fill();

    grad = g.createRadialGradient(-r * .3, -r * .36, r * .04, 0, 0, r * 1.05);
    grad.addColorStop(0, "rgba(255,255,255,.74)");
    grad.addColorStop(.22, "rgba(238,250,244,.4)");
    grad.addColorStop(.55, "rgba(164,205,190,.17)");
    grad.addColorStop(.8, "rgba(17,54,45,.25)");
    grad.addColorStop(.94, "rgba(224,245,236,.32)");
    grad.addColorStop(1, "rgba(255,255,255,.05)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, r, 0, tau);
    g.fill();

    g.beginPath();
    g.arc(0, 0, r * .65, .3, 1.38);
    g.strokeStyle = "rgba(248,255,251,.46)";
    g.lineWidth = Math.max(.65, r * .14);
    g.lineCap = "round";
    g.stroke();

    g.beginPath();
    g.arc(-r * .34, -r * .38, Math.max(.55, r * .2), 0, tau);
    g.fillStyle = "rgba(255,255,255,.94)";
    g.fill();
    if (r > 2.2) {
      g.beginPath();
      g.arc(r * .25, r * .4, Math.max(.45, r * .085), 0, tau);
      g.fillStyle = "rgba(255,255,255,.58)";
      g.fill();
    }
  }

  function makeDropSprite(elongated) {
    const c = document.createElement("canvas");
    c.width = 160;
    c.height = elongated ? 240 : 160;
    const g = c.getContext("2d");
    g.scale(2, 2);
    g.translate(40, elongated ? 60 : 40);
    if (elongated) g.scale(1, 1.38);
    paintDropShape(g, elongated ? 24 : 23);
    return c;
  }

  function makeSprites() {
    if (!brushSprite) {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const b = c.getContext("2d");
      const grad = b.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, "rgba(0,0,0,1)");
      grad.addColorStop(.68, "rgba(0,0,0,1)");
      grad.addColorStop(.82, "rgba(0,0,0,.86)");
      grad.addColorStop(.92, "rgba(0,0,0,.45)");
      grad.addColorStop(.98, "rgba(0,0,0,.12)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      b.fillStyle = grad;
      b.fillRect(0, 0, 128, 128);
      brushSprite = c;
    }
    if (!dropRound) {
      dropRound = makeDropSprite(false);
      dropLong = makeDropSprite(true);
    }
    if (!grainTile) grainTile = makeGrainTile(96);
  }

  function makeGrainTile(px) {
    const c = document.createElement("canvas");
    c.width = c.height = px;
    const g = c.getContext("2d");
    const img = g.createImageData(px, px);
    const d = img.data;
    const rnd = seedRandom(9182);
    for (let i = 0; i < d.length; i += 4) {
      const v = rnd();
      if (v < .42) {
        const a = rnd() * rnd() * 76;
        d[i] = 245; d[i + 1] = 252; d[i + 2] = 247; d[i + 3] = a;
      } else if (v < .72) {
        const a = rnd() * rnd() * 58;
        d[i] = 8; d[i + 1] = 38; d[i + 2] = 31; d[i + 3] = a;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  function paintDrop(g, x, y, r, rnd) {
    const stretched = rnd() < .3;
    g.save();
    g.translate(x, y);
    if (stretched) g.rotate((rnd() - .5) * .24);
    if (stretched) g.scale(1, 1.08 + rnd() * .12);
    paintDropShape(g, r);
    g.restore();
  }

  function paintFogArtwork(g, photo, view, opts = {}) {
    const W = opts.width || width, H = opts.height || height;
    const S = opts.scale || scale;
    const lowPower = navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2 ||
      navigator.deviceMemory && navigator.deviceMemory <= 2 ||
      navigator.connection && navigator.connection.saveData;
    const density = lowPower ? .58 : 1;
    const rnd = seedRandom(4073 + forest.scene * 977 + W * 3 + H);
    g.setTransform(S, 0, 0, S, 0, 0);
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();

    // The view behind the glass: the actual visible photograph, blurred and
    // lifted into a cool, luminous condensation instead of a flat white veil.
    const blur = clamp(W * .021, 8, 16);
    const supportsFilter = "filter" in CanvasRenderingContext2D.prototype;
    if (photo && photo.naturalWidth && photo.naturalHeight) {
      if (supportsFilter) {
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.filter = "blur(" + (blur * S).toFixed(1) + "px) saturate(.84) brightness(1.16) contrast(.94)";
        g.drawImage(photo, view.originX * S, view.originY * S, view.pictureWidth * S, view.pictureHeight * S);
        g.restore();
      } else {
        const tw = Math.max(16, Math.round(W / 14)), th = Math.max(10, Math.round(H / 14));
        const small = document.createElement("canvas");
        small.width = tw; small.height = th;
        const sg = small.getContext("2d");
        const k = tw / W;
        sg.imageSmoothingEnabled = true;
        sg.imageSmoothingQuality = "high";
        sg.drawImage(photo, view.originX * k, view.originY * k, view.pictureWidth * k, view.pictureHeight * k);
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = "high";
        g.globalAlpha = .9;
        g.drawImage(small, 0, 0, W, H);
        g.globalAlpha = 1;
        g.fillStyle = "rgba(210,234,221,.2)";
        g.fillRect(0, 0, W, H);
      }
    } else {
      const fallback = g.createLinearGradient(0, 0, W, H);
      fallback.addColorStop(0, "#accbb9");
      fallback.addColorStop(.55, "#5b8d79");
      fallback.addColorStop(1, "#204b3d");
      g.fillStyle = fallback;
      g.fillRect(0, 0, W, H);
    }

    // Milky tonal layers: warm light blooming through the canopy, cooler and
    // deeper toward the wet lower-left corner.
    let grad = g.createLinearGradient(0, 0, W * .78, H);
    grad.addColorStop(0, "rgba(220,240,227,.24)");
    grad.addColorStop(.5, "rgba(190,222,208,.13)");
    grad.addColorStop(1, "rgba(10,58,48,.12)");
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    grad = g.createRadialGradient(W * .65, H * .27, 0, W * .65, H * .27, W * .5);
    grad.addColorStop(0, "rgba(255,247,216,.48)");
    grad.addColorStop(.38, "rgba(247,243,212,.22)");
    grad.addColorStop(1, "rgba(247,243,212,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    grad = g.createRadialGradient(W * .12, H * .95, 0, W * .12, H * .95, Math.max(W, H) * .72);
    grad.addColorStop(0, "rgba(3,34,28,.36)");
    grad.addColorStop(.56, "rgba(5,40,33,.13)");
    grad.addColorStop(1, "rgba(5,40,33,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    // Frosted grain.
    const grain = g.createPattern(opts.grainTile || grainTile, "repeat");
    if (grain) {
      g.save();
      g.globalAlpha = lowPower ? .48 : .64;
      g.fillStyle = grain;
      g.fillRect(0, 0, W, H);
      g.restore();
    }

    // Soft micro-condensation stipple, then lens-like beads catching the light.
    const area = W * H;
    const speckCount = Math.round(clamp(area / 250, 110, 950) * density);
    const highlight = new Path2D(), soft = new Path2D(), shadow = new Path2D();
    for (let i = 0; i < speckCount; i++) {
      const x = rnd() * W, y = rnd() * H;
      const r = .4 + rnd() * rnd() * 1.25;
      const p = rnd() < .28 ? highlight : soft;
      p.moveTo(x + r, y);
      p.arc(x, y, r, 0, tau);
      if (rnd() < .45) {
        const sr = r * .9;
        shadow.moveTo(x + .45 + sr, y + .55);
        shadow.arc(x + .45, y + .55, sr, 0, tau);
      }
    }
    g.fillStyle = "rgba(2,22,17,.14)";
    g.fill(shadow);
    g.fillStyle = "rgba(232,247,238,.19)";
    g.fill(soft);
    g.fillStyle = "rgba(250,255,251,.34)";
    g.fill(highlight);

    // A few gently curved run tracks where heavier drops have slid downward.
    const runCount = Math.max(1, Math.round((W < 420 ? 1 : 3) * density));
    for (let i = 0; i < runCount; i++) {
      const x = W * (.09 + rnd() * .82);
      const len = H * (.08 + rnd() * .13);
      const y = H * (.5 + rnd() * .4);
      const bend = (rnd() - .5) * len * .34;
      const r = 5.4 + rnd() * 3;
      g.save();
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x, y - len);
      g.bezierCurveTo(x + bend * 1.3, y - len * .36, x - bend * .7, y - len * .7, x, y);
      g.strokeStyle = "rgba(4,30,23,.075)";
      g.lineWidth = r * .72;
      g.stroke();
      g.strokeStyle = "rgba(247,255,250,.11)";
      g.lineWidth = Math.max(.7, r * .2);
      g.stroke();
      g.restore();
      g.save();
      g.translate(x, y);
      g.scale(1, 1.38);
      paintDropShape(g, r * .72);
      g.restore();
      for (let j = 0; j < 2; j++) {
        paintDrop(g, x - bend * (.4 + j * .35) + (rnd() - .5) * 8, y - len * (.35 + j * .28), 1.3 + rnd() * 1.4, rnd);
      }
    }

    // Distinct condensation beads, rendered from small lens sprites.
    const beadCount = Math.round(clamp(area / 330, 40, 680) * density);
    for (let i = 0; i < beadCount; i++) {
      const x = rnd() * W, y = rnd() * H;
      const r = .68 + rnd() * rnd() * 2.2;
      const long = r > 1.35 && rnd() < .22;
      g.save();
      g.translate(x, y);
      g.globalAlpha = .56 + rnd() * .42;
      if (long) {
        g.rotate((rnd() - .5) * .35);
        g.drawImage(dropLong, -2 * r, -2.5 * r, 4 * r, 5 * r);
      } else {
        g.drawImage(dropRound, -1.73913 * r, -1.73913 * r, 3.47826 * r, 3.47826 * r);
      }
      g.restore();
    }

    // Medium beads drawn directly so each has its own highlight and shadow.
    const mediumCount = Math.round(clamp(area / 2400, 14, 120) * density);
    for (let i = 0; i < mediumCount; i++) {
      const x = rnd() * W, y = rnd() * H;
      const r = 2 + Math.pow(rnd(), 1.55) * 3.4;
      paintDrop(g, x, y, r, rnd);
    }

    // Glass sheen and a soft vignette give the pane depth.
    g.save();
    const sheen = g.createLinearGradient(0, 0, W, H);
    sheen.addColorStop(0, "rgba(255,255,255,.15)");
    sheen.addColorStop(.2, "rgba(255,255,255,.04)");
    sheen.addColorStop(.42, "rgba(255,255,255,0)");
    sheen.addColorStop(.66, "rgba(255,255,255,.055)");
    sheen.addColorStop(.82, "rgba(255,255,255,0)");
    sheen.addColorStop(1, "rgba(255,255,255,.045)");
    g.fillStyle = sheen;
    g.fillRect(0, 0, W, H);
    const rim = g.createLinearGradient(0, 0, 0, Math.max(18, H * .09));
    rim.addColorStop(0, "rgba(255,255,255,.15)");
    rim.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = rim;
    g.fillRect(0, 0, W, Math.max(18, H * .09));
    g.restore();

    grad = g.createRadialGradient(W * .48, H * .43, Math.min(W, H) * .32, W * .48, H * .43, Math.max(W, H) * .76);
    grad.addColorStop(0, "rgba(4,29,22,0)");
    grad.addColorStop(1, "rgba(3,27,21,.23)");
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    // Keep every control crisp: a soft feathered defog pocket sits around the
    // ambience buttons, baked into the fog layer beneath them.
    if (ambience && opts.controls !== false) {
      const padX = 6, padY = 5;
      const x = ambience.offsetLeft - padX;
      const y = ambience.offsetTop - padY;
      const w = ambience.offsetWidth + padX * 2 + 2;
      const h = ambience.offsetHeight + padY * 2;
      g.save();
      g.globalCompositeOperation = "destination-out";
      if (supportsFilter) {
        g.filter = "blur(" + clamp(W * .016, 6, 11).toFixed(1) + "px)";
        g.fillStyle = "rgba(0,0,0,.9)";
        roundedRect(g, x, y, w, h, h / 2);
        g.fill();
      } else {
        g.fillStyle = "rgba(0,0,0,.5)";
        roundedRect(g, x - 5, y - 4, w + 10, h + 8, (h + 8) / 2);
        g.fill();
        g.fillStyle = "rgba(0,0,0,.68)";
        roundedRect(g, x + 2, y + 2, w - 4, h - 4, (h - 4) / 2);
        g.fill();
      }
      g.restore();
    }
    g.restore();
  }

  // ---- Geometry and buffers ------------------------------------------------

  function measure() {
    const w = home.clientWidth, h = home.clientHeight;
    if (!w || !h) return false;
    width = w;
    height = h;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    scale = Math.min(dpr, 1.5, Math.sqrt(1350000 / (width * height)));
    scale = clamp(scale, .6, 1.5);
    fw = Math.max(1, Math.round(width * scale));
    fh = Math.max(1, Math.round(height * scale));
    // Keep fine strokes separate even on the smallest print.
    brushRadius = clamp(width * .015, 4.5, 11);
    return true;
  }

  function buildFogBase() {
    const view = forest.view();
    fogBase = document.createElement("canvas");
    fogBase.width = fw;
    fogBase.height = fh;
    const g = fogBase.getContext("2d");
    paintFogArtwork(g, forest.photo, view);
    builtScene = forest.scene;
    needsRender = true;
  }

  // Clean, high-resolution still of the moment: the photograph cropped exactly
  // as window.haoshuForest projects it, the weather layer, and the frosted
  // glass with the visitor's writing. No controls, hint or brush ring.
  function captureImage(targetWidth = 1600) {
    if (mode !== "on" || !width || !height) return null;
    const view = forest.view();
    const photo = forest.photo;
    const vw = view.width || width, vh = view.height || height;
    const outW = Math.round(clamp(targetWidth, 320, 2000));
    const outH = Math.max(1, Math.round(outW * vh / vw));
    const out = document.createElement("canvas");
    out.width = outW;
    out.height = outH;
    const g = out.getContext("2d");
    if (!g) return null;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";

    // 1. Original photograph, cropped to the visible projection at HD size.
    const pw = view.pictureWidth, ph = view.pictureHeight;
    if (photo && photo.naturalWidth && photo.naturalHeight && pw > 0 && ph > 0) {
      const ox = view.originX + (view.offsetX || 0), oy = view.originY + (view.offsetY || 0);
      const nw = photo.naturalWidth, nh = photo.naturalHeight;
      const sx = clamp((0 - ox) / pw * nw, 0, nw);
      const sy = clamp((0 - oy) / ph * nh, 0, nh);
      const sw = clamp((vw - ox) / pw * nw, 0, nw) - sx;
      const sh = clamp((vh - oy) / ph * nh, 0, nh) - sy;
      if (sw > 1 && sh > 1) g.drawImage(photo, sx, sy, sw, sh, 0, 0, outW, outH);
      else { g.fillStyle = "#0f342b"; g.fillRect(0, 0, outW, outH); }
    } else {
      g.fillStyle = "#0f342b";
      g.fillRect(0, 0, outW, outH);
    }

    // 2. Weather: rain, river glints and fireflies as they are right now.
    const weather = document.querySelector("#weather");
    if (weather && weather.width > 0 && weather.height > 0) {
      g.drawImage(weather, 0, 0, outW, outH);
    }

    // 3. Frosted glass + wiped writing, rebuilt at capture resolution without
    // the baked-in button pocket so nothing from the UI leaks into the card.
    const k = outW / vw;
    const fog = document.createElement("canvas");
    fog.width = outW;
    fog.height = outH;
    const fg = fog.getContext("2d");
    if (fg && fogBase && mask) {
      const grainPx = Math.round(96 * clamp(k, 1, 3));
      paintFogArtwork(fg, photo, view, {
        scale: k,
        width: width,
        height: height,
        grainTile: grainPx > 96 ? makeGrainTile(grainPx) : grainTile,
        controls: false
      });
      fg.setTransform(1, 0, 0, 1, 0, 0);
      fg.globalCompositeOperation = "destination-in";
      fg.imageSmoothingEnabled = true;
      fg.imageSmoothingQuality = "high";
      fg.drawImage(mask, 0, 0, mw, mh, 0, 0, outW, outH);
      fg.globalCompositeOperation = "source-over";
      g.globalAlpha = clamp(fogLevel, 0, 1);
      g.drawImage(fog, 0, 0);
      g.globalAlpha = 1;
    }
    fog.width = fog.height = 0;
    return out;
  }

  function setupBuffers(preserveMask) {
    const oldMask = preserveMask && mask && hasCleared ? mask : null;
    canvas.width = fw;
    canvas.height = fh;

    mw = Math.max(1, Math.round(width * Math.min(.9, scale, Math.sqrt(MASK_BUDGET / (width * height)))));
    mh = Math.max(1, Math.round(height * Math.min(.9, scale, Math.sqrt(MASK_BUDGET / (width * height)))));
    const next = document.createElement("canvas");
    next.width = mw;
    next.height = mh;
    const mg = next.getContext("2d", {willReadFrequently: true});
    if (oldMask) {
      mg.imageSmoothingEnabled = true;
      mg.imageSmoothingQuality = "high";
      mg.drawImage(oldMask, 0, 0, mw, mh);
      hasCleared = true;
    } else {
      mg.fillStyle = "#fff";
      mg.fillRect(0, 0, mw, mh);
      hasCleared = false;
    }
    mg.setTransform(mw / width, 0, 0, mh / height, 0, 0);
    mg.globalCompositeOperation = "destination-out";
    mask = next;
    mctx = mg;
    lastDecay = 0;
    ring.x = clamp(ring.x, 0, width);
    ring.y = clamp(ring.y, 0, height);
    buildFogBase();
  }

  // ---- Wiping into the mask ------------------------------------------------

  // pointer events come in viewport coordinates; map them through the inverse
  // of the tilted print transform into the photograph's own pixel space.
  function makeMapper() {
    const bounds = home.getBoundingClientRect();
    const raw = getComputedStyle(home.parentElement).transform;
    const inv = raw && raw !== "none" ? new DOMMatrixReadOnly(raw).inverse() : new DOMMatrixReadOnly();
    const cx = bounds.left + bounds.width / 2, cy = bounds.top + bounds.height / 2;
    const a = inv.a, b = inv.b, c = inv.c, d = inv.d, e = inv.e, f = inv.f;
    return (clientX, clientY) => {
      const dx = clientX - cx, dy = clientY - cy;
      return {x: width / 2 + a * dx + c * dy + e, y: height / 2 + b * dx + d * dy + f};
    };
  }

  function stamp(x, y, r, alpha = 1) {
    if (!mctx) return;
    mctx.globalAlpha = alpha;
    mctx.drawImage(brushSprite, x - r, y - r, r * 2, r * 2);
    mctx.globalAlpha = 1;
  }

  function edgeBead(cx, cy, r) {
    const angle = Math.random() * tau;
    const dist = r * (1.01 + Math.random() * .2);
    const br = Math.max(1, r * (.055 + Math.random() * .075));
    stamp(cx + Math.cos(angle) * dist, cy + Math.sin(angle) * dist, br, .5 + Math.random() * .4);
  }

  function wipeLine(x0, y0, x1, y1, r) {
    const dx = x1 - x0, dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < .3) return 0;
    const step = Math.max(2.2, r * .2);
    const n = Math.max(1, Math.min(360, Math.ceil(dist / step)));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      stamp(x0 + dx * t, y0 + dy * t, r, 1);
    }
    return dist;
  }

  function hideHint() {
    if (!hint || hint.classList.contains("used")) return;
    hint.classList.add("used");
    hint.setAttribute("aria-hidden", "true");
  }

  function inside(p) {
    return p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;
  }

  function extendStroke(x, y) {
    const dx = x - stroke.lx, dy = y - stroke.ly;
    const dist = Math.hypot(dx, dy);
    if (dist < .45) {
      stroke.lx = x;
      stroke.ly = y;
      return;
    }
    wipeLine(stroke.lx, stroke.ly, x, y, stroke.r);
    const before = stroke.moved;
    stroke.moved += dist;
    if (Math.floor(stroke.moved / (stroke.r * .72)) > Math.floor(before / (stroke.r * .72))) {
      edgeBead(x, y, stroke.r);
    }
    stroke.lx = x;
    stroke.ly = y;
    if (stroke.moved > 26) hideHint();
  }

  function endStroke(event) {
    if (!stroke) return;
    if (event && event.pointerId !== undefined && event.pointerId !== stroke.id) return;
    const id = stroke.id;
    stroke = null;
    try { canvas.releasePointerCapture(id); } catch {}
    needsRender = true;
    ensureLoop();
  }

  // ---- Refogging -----------------------------------------------------------

  function decay(dt) {
    if (!mctx || !hasCleared) return;
    const img = mctx.getImageData(0, 0, mw, mh);
    const d = img.data;
    const decayFactor = Math.exp(-Math.max(0, Math.min(dt, .8)) / REFOG_TAU);
    let any = false;
    for (let i = 3; i < d.length; i += 4) {
      const a = d[i];
      if (a < 255) {
        const next = 255 - Math.floor((255 - a) * decayFactor);
        d[i] = next;
        if (next < 255) any = true;
      }
    }
    if (!any) {
      for (let i = 3; i < d.length; i += 4) d[i] = 255;
      hasCleared = false;
    }
    mctx.putImageData(img, 0, 0);
    needsRender = true;
  }

  // ---- Rendering loop ------------------------------------------------------

  function render() {
    needsRender = false;
    const a = clamp(fogLevel, 0, 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, fw, fh);
    if (a > .002 && fogBase && mask) {
      ctx.globalAlpha = a;
      ctx.drawImage(fogBase, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "destination-in";
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(mask, 0, 0, mw, mh, 0, 0, fw, fh);
      ctx.globalCompositeOperation = "source-over";
    }
    if (mode === "on" && ring.visible && a > .05) {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, brushRadius, 0, tau);
      ctx.strokeStyle = "rgba(5,30,24,.44)";
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, brushRadius, 0, tau);
      ctx.strokeStyle = "rgba(247,255,250,.9)";
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, 1.8, 0, tau);
      ctx.fillStyle = "rgba(247,255,250,.86)";
      ctx.fill();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }

  function ensureLoop() {
    if (mode === "off" || frameId || document.hidden) return;
    frameId = requestAnimationFrame(tick);
  }

  function tick(now) {
    frameId = 0;
    if (mode === "off") return;
    lastFrame = now;
    const instant = instantMotion();
    if (mode === "on") {
      if (instant) {
        if (fogLevel < 1) {
          fogLevel = 1;
          needsRender = true;
        }
      } else if (fogLevel < 1) {
        const t = clamp((now - fadeStart) / (fadeDur * 1000), 0, 1);
        const eased = t * t * (3 - 2 * t);
        fogLevel = fadeFrom + (1 - fadeFrom) * eased;
        needsRender = true;
        if (t >= 1) fogLevel = 1;
      }
      if (hasCleared && !frozen) {
        if (!lastDecay) {
          lastDecay = now;
        } else if (now - lastDecay >= DECAY_STEP) {
          decay((now - lastDecay) / 1000);
          lastDecay = now;
        }
      }
    } else if (mode === "leaving") {
      if (instant) {
        dispose();
        return;
      }
      const t = clamp((now - fadeStart) / (fadeDur * 1000), 0, 1);
      fogLevel = fadeFrom * (1 - t) * (1 - t);
      needsRender = true;
      if (t >= 1) {
        dispose();
        return;
      }
    }
    if (needsRender) render();
    const fadingIn = mode === "on" && fogLevel < 1 && !instant;
    if (fadingIn || mode === "leaving" || (mode === "on" && hasCleared && !frozen)) {
      frameId = requestAnimationFrame(tick);
    } else {
      lastFrame = 0;
    }
  }

  // Pause the ink's slow fade while a postcard preview is open, and clear the
  // brush ring so the live glass is tidy behind the dialog.
  function freeze() {
    if (mode !== "on") return false;
    frozen = true;
    if (stroke) endStroke();
    ring.visible = false;
    needsRender = true;
    if (fw && fh && fogBase && mask) render();
    return true;
  }

  function thaw() {
    if (!frozen) return;
    frozen = false;
    lastDecay = 0;
    lastFrame = 0;
    needsRender = true;
    ensureLoop();
  }

  // ---- Enter, leave, resize and scene changes ------------------------------

  function setToggleState(on) {
    toggle.setAttribute("aria-pressed", String(on));
    label.textContent = on ? text.exitLabel : text.enterLabel;
    toggle.title = on ? text.exitTitle : text.enterTitle;
    toggle.setAttribute("aria-label", toggle.title);
  }

  function enter(source) {
    const wasOff = mode === "off";
    if (wasOff) {
      if (!measure()) return;
      makeSprites();
    }
    mode = "on";
    frozen = false;
    forest.settle?.();
    root.classList.add("mist-on");
    if (wasOff) {
      setupBuffers(false);
    } else if (home.clientWidth !== width || home.clientHeight !== height) {
      if (measure()) setupBuffers(true);
    }
    if (builtScene !== forest.scene) buildFogBase();

    canvas.hidden = false;
    canvas.setAttribute("tabindex", "0");
    canvas.setAttribute("role", "application");
    canvas.setAttribute("aria-label", text.canvasLabel);
    canvas.setAttribute("aria-hidden", "false");
    setToggleState(true);
    hint?.classList.remove("used");
    hint?.setAttribute("aria-hidden", "false");
    if (status) status.textContent = text.onStatus;
    if (resizeObserver) resizeObserver.observe(home);

    ring.visible = false;
    ring.x = ring.x || width / 2;
    ring.y = ring.y || height / 2;
    if (source === "keyboard") {
      ring.x = width / 2;
      ring.y = height / 2;
      ring.visible = true;
      canvas.focus({preventScroll: true});
    }
    const instant = instantMotion();
    if (instant) {
      fogLevel = 1;
      fadeFrom = 1;
    } else {
      fadeFrom = fogLevel;
      fadeStart = performance.now();
      fadeDur = Math.max(.08, FADE_IN * (1 - fogLevel));
    }
    needsRender = true;
    lastFrame = 0;
    ensureLoop();
  }

  function exit(refocus = true) {
    if (mode !== "on") return;
    endStroke();
    stroke = null;
    frozen = false;
    mode = "leaving";
    ring.visible = false;
    root.classList.remove("mist-on");
    hint?.classList.remove("used");
    hint?.setAttribute("aria-hidden", "true");
    setToggleState(false);
    if (status) status.textContent = text.offStatus;
    canvas.setAttribute("tabindex", "-1");
    canvas.removeAttribute("role");
    canvas.removeAttribute("aria-label");
    canvas.setAttribute("aria-hidden", "true");
    const hadFocus = document.activeElement === canvas;
    if (hadFocus) canvas.blur();
    if (refocus && hadFocus) toggle.focus({preventScroll: true});
    if (resizeObserver) resizeObserver.disconnect();
    if (instantMotion() || fogLevel <= .002) {
      dispose();
      return;
    }
    fadeFrom = fogLevel;
    fadeStart = performance.now();
    fadeDur = FADE_OUT * Math.max(.2, fogLevel);
    needsRender = true;
    lastFrame = 0;
    ensureLoop();
  }

  function dispose() {
    cancelAnimationFrame(frameId);
    frameId = 0;
    mode = "off";
    frozen = false;
    fogLevel = 0;
    fadeFrom = 0;
    needsRender = false;
    hasCleared = false;
    lastFrame = 0;
    lastDecay = 0;
    stroke = null;
    builtScene = -1;
    ring.visible = false;
    if (resizeObserver) resizeObserver.disconnect();
    root.classList.remove("mist-on");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.width = 0;
    canvas.height = 0;
    canvas.hidden = true;
    canvas.removeAttribute("tabindex");
    canvas.removeAttribute("role");
    canvas.removeAttribute("aria-label");
    canvas.setAttribute("aria-hidden", "true");
    fogBase = null;
    mask = null;
    mctx = null;
    mw = mh = fw = fh = 0;
  }

  function handleResize() {
    if (mode === "off") return;
    if (home.clientWidth === width && home.clientHeight === height) return;
    if (!measure()) return;
    setupBuffers(true);
    lastFrame = 0;
    ensureLoop();
  }

  let resizeObserver = null;
  if ("ResizeObserver" in window) {
    resizeObserver = new ResizeObserver(handleResize);
  }
  window.addEventListener("resize", handleResize);
  // A mouse wheel or trackpad scroll moves the glass under a stationary
  // pointer; hide the stale ring until the pointer moves again.
  window.addEventListener("scroll", () => {
    if (mode === "on" && !stroke && ring.visible) {
      ring.visible = false;
      needsRender = true;
      ensureLoop();
    }
  }, {passive: true});

  window.addEventListener("forest:scenechange", () => {
    if (mode !== "on") return;
    forest.settle?.();
    if (builtScene !== forest.scene) {
      buildFogBase();
      ensureLoop();
    }
  });

  // ---- Pointer and keyboard input -----------------------------------------

  canvas.addEventListener("pointerdown", event => {
    if (mode !== "on") return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    canvas.focus({preventScroll: true});
    const map = makeMapper();
    const p = map(event.clientX, event.clientY);
    try { canvas.setPointerCapture(event.pointerId); } catch {}
    const r = brushRadius + (event.pointerType === "touch" ? 1.5 : 0);
    stroke = {id: event.pointerId, lx: p.x, ly: p.y, moved: 0, r, pointerType: event.pointerType};
    ring.x = p.x;
    ring.y = p.y;
    ring.visible = event.pointerType !== "touch" && inside(p);
    stamp(p.x, p.y, r, 1);
    edgeBead(p.x, p.y, r);
    edgeBead(p.x, p.y, r);
    hasCleared = true;
    lastDecay = 0;
    needsRender = true;
    ensureLoop();
  }, {passive: false});

  canvas.addEventListener("pointermove", event => {
    if (mode !== "on") return;
    if (stroke && event.pointerId === stroke.id) {
      event.preventDefault();
      event.stopPropagation();
      const map = makeMapper();
      let coalesced = null;
      if (typeof event.getCoalescedEvents === "function") {
        try { coalesced = event.getCoalescedEvents(); } catch {}
      }
      if (coalesced && coalesced.length > 1) {
        for (const item of coalesced) {
          const q = map(item.clientX, item.clientY);
          extendStroke(q.x, q.y);
        }
      }
      const p = map(event.clientX, event.clientY);
      extendStroke(p.x, p.y);
      ring.x = p.x;
      ring.y = p.y;
      ring.visible = event.pointerType !== "touch" && inside(p);
      hasCleared = true;
      needsRender = true;
      ensureLoop();
      return;
    }
    if (event.pointerType === "touch") return;
    // While idle, the ring previews the next wipe. Keep forest's custom cursor
    // from drawing over the glass while the pointer is here.
    event.stopPropagation();
    const p = makeMapper()(event.clientX, event.clientY);
    ring.x = p.x;
    ring.y = p.y;
    ring.visible = inside(p);
    needsRender = true;
    ensureLoop();
  }, {passive: false});

  const finish = event => {
    if (mode !== "on") return;
    if (stroke && event.pointerId === stroke.id) {
      event.stopPropagation();
      endStroke(event);
    }
  };
  canvas.addEventListener("pointerup", finish);
  canvas.addEventListener("pointercancel", finish);
  canvas.addEventListener("lostpointercapture", finish);
  canvas.addEventListener("pointerleave", () => {
    if (mode !== "on" || stroke) return;
    if (ring.visible) {
      ring.visible = false;
      needsRender = true;
      ensureLoop();
    }
  });
  canvas.addEventListener("click", event => {
    if (mode === "on") event.stopPropagation();
  });
  canvas.addEventListener("contextmenu", event => {
    if (mode === "on") event.preventDefault();
  });
  canvas.addEventListener("dragstart", event => event.preventDefault());
  canvas.addEventListener("focus", () => {
    if (mode !== "on" || ring.visible) return;
    if (canvas.matches(":focus-visible")) {
      ring.x = width / 2;
      ring.y = height / 2;
      ring.visible = true;
      needsRender = true;
      ensureLoop();
    }
  });
  canvas.addEventListener("blur", () => {
    if (!stroke && ring.visible) {
      ring.visible = false;
      needsRender = true;
      ensureLoop();
    }
  });

  document.addEventListener("keydown", event => {
    if (mode !== "on") return;
    if (event.key === "Escape") {
      const target = event.target;
      if (target instanceof Element && target.closest("dialog[open]")) return;
      const typing = target instanceof Element && target.closest("input, textarea, select, [contenteditable='true']");
      if (target === canvas || target === toggle || !typing) {
        event.preventDefault();
        exit(true);
      }
      return;
    }
    if (event.target !== canvas) return;
    const step = event.shiftKey ? 26 : 12;
    let dx = 0, dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    else if (event.key === "ArrowRight") dx = step;
    else if (event.key === "ArrowUp") dy = -step;
    else if (event.key === "ArrowDown") dy = step;
    if (dx || dy) {
      event.preventDefault();
      event.stopPropagation();
      const r = brushRadius;
      if (!ring.visible) {
        ring.x = width / 2;
        ring.y = height / 2;
        ring.visible = true;
      }
      const nx = clamp(ring.x + dx, r * .55, width - r * .55);
      const ny = clamp(ring.y + dy, r * .55, height - r * .55);
      if (nx !== ring.x || ny !== ring.y) {
        const moved = wipeLine(ring.x, ring.y, nx, ny, r);
        if (moved > r * .55) edgeBead(nx, ny, r);
        hasCleared = true;
        lastDecay = 0;
        hideHint();
      }
      ring.x = nx;
      ring.y = ny;
      needsRender = true;
      ensureLoop();
      return;
    }
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      const r = brushRadius;
      if (!ring.visible) {
        ring.x = width / 2;
        ring.y = height / 2;
        ring.visible = true;
      }
      stamp(ring.x, ring.y, r, 1);
      edgeBead(ring.x, ring.y, r);
      edgeBead(ring.x, ring.y, r);
      hasCleared = true;
      lastDecay = 0;
      hideHint();
      needsRender = true;
      ensureLoop();
    }
  });

  toggle.addEventListener("click", event => {
    if (mode === "on") exit(true);
    else enter(event.detail === 0 ? "keyboard" : "pointer");
  });

  document.getElementById("writeOnPhoto")?.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (mode !== "on") enter(event.detail === 0 ? "keyboard" : "pointer");
    if (!event.detail) requestAnimationFrame(() => canvas.focus({preventScroll: true}));
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      cancelAnimationFrame(frameId);
      frameId = 0;
      lastFrame = 0;
      if (stroke) endStroke(null);
    } else if (mode !== "off") {
      lastFrame = 0;
      lastDecay = 0;
      needsRender = true;
      ensureLoop();
    }
  });

  window.addEventListener("pagehide", () => {
    cancelAnimationFrame(frameId);
    frameId = 0;
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted && mode !== "off") {
      lastFrame = 0;
      lastDecay = 0;
      needsRender = true;
      ensureLoop();
    }
  });

  window.haoshuMist = { freeze, thaw, capture: captureImage };

  setToggleState(false);
})();
