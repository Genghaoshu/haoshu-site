// Cover / ending — 夏日木桌窗景 · 傍晚斜光、树影、玻璃反光与斜阳尘粒
// Pure canvas-2D layer module. No listeners, timers, image loading or DOM outside private
// offscreen caches. The cover photograph is always drawn verbatim at `rect`; every light,
// shadow and particle lives in the 1672x941 photo coordinate space and follows `rect`.

const IW = 1672;
const IH = 941;
const TAU = Math.PI * 2;
const MASK_W = 418;
const MASK_H = 235;
const DYN_W = 480;
const DYN_H = 270;
const GOBO_W = 560;
const GOBO_H = 315;

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Box-blur only the alpha channel in place, RGB forced white for later source-in tinting.
function blurAlpha(canvas, radius, passes) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const w = canvas.width, h = canvas.height, n = w * h;
  if (!ctx || !w || !h) return;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = d[i * 4 + 3];
  const inv = 1 / (2 * radius + 1);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += a[row + clamp(k, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        b[row + x] = sum * inv;
        sum += a[row + Math.min(w - 1, x + radius + 1)] - a[row + Math.max(0, x - radius)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += b[clamp(k, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = sum * inv;
        sum += b[Math.min(h - 1, y + radius + 1) * w + x] - b[Math.max(0, y - radius) * w + x];
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = a[i];
  }
  ctx.putImageData(img, 0, 0);
}
function tint(canvas, color) {
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// procedural canopy gobos (built once)
// ---------------------------------------------------------------------------
function leafFill(g, rx, ry) {
  g.beginPath();
  g.moveTo(-rx, 0);
  g.bezierCurveTo(-rx * 0.42, -ry, rx * 0.42, -ry, rx, 0);
  g.bezierCurveTo(rx * 0.42, ry, -rx * 0.42, ry, -rx, 0);
  g.closePath();
  g.fill();
}

function buildShadowGobo(seed, clusters, perCluster, extraLeaves, leafMin, leafMax, blurR, color) {
  const c = makeCanvas(GOBO_W, GOBO_H), g = c.getContext('2d', { willReadFrequently: true });
  const rnd = mulberry32(seed);
  g.fillStyle = '#fff';
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let k = 0; k < clusters; k++) {
    const cx = rnd() * (GOBO_W + 90) - 45;
    const cy = rnd() * (GOBO_H + 70) - 35;
    const ang = rnd() * TAU;
    const len = 44 + rnd() * 74;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const bx = cx - ca * len * 0.5, by = cy - sa * len * 0.5;
    const ex = cx + ca * len * 0.5, ey = cy + sa * len * 0.5;
    // thin twig, barely wider than a penumbra at table distance
    g.lineWidth = 0.9 + rnd() * 1.2;
    g.beginPath();
    g.moveTo(bx, by);
    g.quadraticCurveTo(cx + (rnd() - 0.5) * 22, cy + (rnd() - 0.5) * 18, ex, ey);
    g.stroke();
    const leaves = Math.max(3, perCluster + Math.floor(rnd() * 4) - 1);
    for (let j = 0; j < leaves; j++) {
      const u = 0.04 + (j / leaves) * 0.92 + (rnd() - 0.5) * 0.12;
      const side = (j & 1) ? 1 : -1;
      const spread = 5 + rnd() * 18;
      const px = bx + (ex - bx) * u - sa * side * spread + (rnd() - 0.5) * 8;
      const py = by + (ey - by) * u + ca * side * spread + (rnd() - 0.5) * 8;
      const rx = leafMin + rnd() * (leafMax - leafMin);
      const ry = rx * (0.36 + rnd() * 0.2);
      const lr = ang + side * (0.5 + rnd() * 0.95) + (rnd() - 0.5) * 0.25;
      g.save();
      g.translate(px, py);
      g.rotate(lr);
      leafFill(g, rx, ry);
      g.restore();
    }
  }
  for (let j = 0; j < extraLeaves; j++) {
    const x = rnd() * GOBO_W, y = rnd() * GOBO_H;
    const rx = leafMin * 0.75 + rnd() * (leafMax - leafMin) * 0.55;
    const ry = rx * (0.36 + rnd() * 0.18);
    g.save();
    g.translate(x, y);
    g.rotate(rnd() * TAU);
    leafFill(g, rx, ry);
    g.restore();
  }
  blurAlpha(c, blurR, 2);
  tint(c, color);
  return c;
}

// Soft warm gaps of light; only its intensity pattern matters once masked into the exposure map.
function buildLightGobo(seed) {
  const c = makeCanvas(GOBO_W, GOBO_H), g = c.getContext('2d');
  const rnd = mulberry32(seed);
  g.globalCompositeOperation = 'lighter';
  const clusters = 9;
  for (let k = 0; k < clusters; k++) {
    const cx = rnd() * (GOBO_W + 100) - 50;
    const cy = rnd() * (GOBO_H + 70) - 35;
    const n = 3 + Math.floor(rnd() * 4);
    for (let j = 0; j < n; j++) {
      const px = cx + (rnd() - 0.5) * 108;
      const py = cy + (rnd() - 0.5) * 68;
      const rad = 22 + rnd() * 40;
      const rot = rnd() * Math.PI;
      const sy = 0.3 + rnd() * 0.36;
      g.save();
      g.translate(px, py);
      g.rotate(rot);
      g.scale(1, sy);
      const grd = g.createRadialGradient(0, 0, rad * 0.06, 0, 0, rad);
      grd.addColorStop(0, 'rgba(255,228,190,0.86)');
      grd.addColorStop(0.42, 'rgba(255,205,152,0.5)');
      grd.addColorStop(1, 'rgba(255,186,124,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(0, 0, rad, 0, TAU);
      g.fill();
      g.restore();
    }
  }
  return c;
}

// Exposure mask extracted once from the photograph: where sun currently lands on wood/paper.
function buildExposureMask(base) {
  const c = makeCanvas(MASK_W, MASK_H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(base, 0, 0, MASK_W, MASK_H);
  const img = g.getImageData(0, 0, MASK_W, MASK_H);
  const d = img.data;
  const sx = IW / MASK_W, sy = IH / MASK_H;
  for (let y = 0; y < MASK_H; y++) {
    const py = (y + 0.5) * sy;
    for (let x = 0; x < MASK_W; x++) {
      const px = (x + 0.5) * sx;
      const o = (y * MASK_W + x) * 4;
      let w = 0;
      if (py > 345) {
        const r = d[o], gg = d[o + 1], b = d[o + 2];
        const lum = 0.299 * r + 0.587 * gg + 0.114 * b;
        const warm = r - b;
        w = smooth(36, 118, lum) * (0.46 + 0.54 * smooth(6, 42, warm));
        w *= smooth(345, 408, py);
        if (px > 1360 && px < 1530 && py < 445) w *= 0.78;
        if (px < 210) w *= 0.55;
      }
      d[o] = 255; d[o + 1] = 228; d[o + 2] = 192;
      d[o + 3] = Math.round(clamp(w, 0, 1) * 238);
    }
  }
  g.putImageData(img, 0, 0);
  blurAlpha(c, 2, 2);
  return c;
}

// Faint oblique sun shaft crossing the interior air (kept very low; carries the dust motes).
function buildShaft() {
  const c = makeCanvas(MASK_W, MASK_H), g = c.getContext('2d', { willReadFrequently: true });
  g.setTransform(MASK_W / IW, 0, 0, MASK_H / IH, 0, 0);
  g.fillStyle = '#fff';
  const beams = [
    [[1226, -24], [1322, -24], [812, 964], [430, 964]],
    [[1328, -24], [1408, -24], [1072, 964], [792, 964]],
    [[1420, -24], [1504, -24], [1328, 964], [1118, 964]]
  ];
  for (let i = 0; i < beams.length; i++) {
    const p = beams[i];
    g.beginPath();
    g.moveTo(p[0][0], p[0][1]);
    for (let j = 1; j < p.length; j++) g.lineTo(p[j][0], p[j][1]);
    g.closePath();
    g.fill();
  }
  blurAlpha(c, 6, 2);
  tint(c, '#ffd49a');
  return c;
}

function buildSprites() {
  const sun = makeCanvas(160, 128), sg = sun.getContext('2d');
  let gr = sg.createRadialGradient(80, 64, 2, 80, 64, 78);
  gr.addColorStop(0, 'rgba(255,232,192,0.88)');
  gr.addColorStop(0.24, 'rgba(255,203,140,0.46)');
  gr.addColorStop(0.6, 'rgba(255,168,102,0.13)');
  gr.addColorStop(1, 'rgba(255,150,86,0)');
  sg.fillStyle = gr;
  sg.fillRect(0, 0, 160, 128);

  const streak = makeCanvas(72, 240), tg = streak.getContext('2d');
  gr = tg.createLinearGradient(0, 0, 72, 0);
  gr.addColorStop(0, 'rgba(255,244,226,0)');
  gr.addColorStop(0.3, 'rgba(255,238,214,0.22)');
  gr.addColorStop(0.5, 'rgba(255,248,234,0.86)');
  gr.addColorStop(0.66, 'rgba(255,230,200,0.26)');
  gr.addColorStop(1, 'rgba(255,222,188,0)');
  tg.fillStyle = gr;
  tg.fillRect(0, 0, 72, 240);
  tg.globalCompositeOperation = 'destination-in';
  gr = tg.createLinearGradient(0, 0, 0, 240);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(0.22, 'rgba(0,0,0,0.72)');
  gr.addColorStop(0.55, 'rgba(0,0,0,1)');
  gr.addColorStop(0.82, 'rgba(0,0,0,0.55)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  tg.fillStyle = gr;
  tg.fillRect(0, 0, 72, 240);

  const spark = makeCanvas(64, 64), pg = spark.getContext('2d');
  gr = pg.createRadialGradient(32, 32, 0.5, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,248,234,0.95)');
  gr.addColorStop(0.22, 'rgba(255,228,190,0.5)');
  gr.addColorStop(0.6, 'rgba(255,204,150,0.12)');
  gr.addColorStop(1, 'rgba(255,190,130,0)');
  pg.fillStyle = gr;
  pg.fillRect(0, 0, 64, 64);

  const dust = makeCanvas(32, 32), dg = dust.getContext('2d');
  gr = dg.createRadialGradient(16, 16, 0.4, 16, 16, 15.5);
  gr.addColorStop(0, 'rgba(255,236,204,0.95)');
  gr.addColorStop(0.2, 'rgba(255,222,180,0.56)');
  gr.addColorStop(0.55, 'rgba(255,204,156,0.16)');
  gr.addColorStop(1, 'rgba(255,190,140,0)');
  dg.fillStyle = gr;
  dg.fillRect(0, 0, 32, 32);

  return { sun, streak, spark, dust };
}

// Static airborne motes scattered along the slanting shaft. Slow periodic paths stay
// deterministic for any t (including still/export frames) and never wrap visibly.
function buildDust() {
  const rnd = mulberry32(7331);
  const list = [];
  for (let i = 0; i < 26; i++) {
    const y0 = 352 + rnd() * 506;
    const cx = 1200 - 0.935 * (y0 - 280);
    const wid = 108 + 0.34 * (y0 - 280);
    const v = rnd() + rnd() - 1;
    const x0 = clamp(cx + v * wid, 235, 1480);
    list.push({
      x0, y0,
      ax: 7 + rnd() * 18, ay: 6 + rnd() * 15,
      wx: 0.05 + rnd() * 0.09, wy: 0.045 + rnd() * 0.08,
      px: rnd() * TAU, py: rnd() * TAU,
      sx: 0.11 + rnd() * 0.16, sy: 0.09 + rnd() * 0.14,
      p2: rnd() * TAU,
      tw: 0.22 + rnd() * 0.3, tp: rnd() * TAU,
      size: 1.05 + rnd() * 1.4
    });
  }
  return list;
}

// ---------------------------------------------------------------------------
// photo-space silhouettes of the window panes and the water glass
// ---------------------------------------------------------------------------
function makePanePath() {
  const p = new Path2D();
  p.moveTo(652, 0); p.lineTo(758, 0); p.lineTo(758, 297); p.lineTo(654, 297); p.closePath();
  p.moveTo(824, 0); p.lineTo(1494, 0); p.lineTo(1494, 301); p.lineTo(824, 301); p.closePath();
  p.moveTo(1551, 0); p.lineTo(1622, 0); p.lineTo(1625, 226); p.lineTo(1552, 266); p.closePath();
  return p;
}
function makeGlassPath() {
  const p = new Path2D();
  p.moveTo(1372, 238);
  p.bezierCurveTo(1373, 280, 1378, 345, 1384, 392);
  p.bezierCurveTo(1387, 410, 1402, 423, 1432, 426);
  p.bezierCurveTo(1448, 427, 1458, 420, 1464, 402);
  p.bezierCurveTo(1470, 385, 1474, 370, 1480, 358);
  p.bezierCurveTo(1488, 343, 1500, 310, 1521, 240);
  p.bezierCurveTo(1512, 227, 1482, 222, 1447, 222);
  p.bezierCurveTo(1408, 222, 1377, 227, 1372, 238);
  p.closePath();
  return p;
}

// Shared per-frame scalar wind values (no allocation in the render loop).
const W = { breath: 0.5, gust: 0.5, sway: 0 };
function sampleWind(t) {
  const a = Math.sin(t * 0.131 + 0.4);
  const b = Math.sin(t * 0.27 + 1.2 + 0.5 * Math.sin(t * 0.71));
  const c = Math.sin(t * 0.57 + 0.3 + 0.45 * Math.sin(t * 0.19));
  const d = Math.sin(t * 0.93 + 1.9 + 0.7 * Math.sin(t * 0.33));
  W.breath = clamp(0.5 + 0.27 * a + 0.16 * c + 0.07 * d, 0, 1);
  W.gust = clamp(0.48 + 0.3 * b + 0.16 * a + 0.06 * c, 0, 1);
  W.sway = 0.62 * b + 0.28 * c + 0.1 * d;
  return W;
}

// ---------------------------------------------------------------------------
// public module API
// ---------------------------------------------------------------------------
export function create() {
  let C = null;
  let disposed = false;
  let simT = 0;
  let started = false;

  function build(base) {
    return {
      mask: buildExposureMask(base),
      dyn: makeCanvas(DYN_W, DYN_H),
      shadowA: buildShadowGobo(13, 12, 8, 30, 6.5, 13, 3, '#8d755e'),
      shadowB: buildShadowGobo(31, 15, 8, 34, 4, 9, 2.2, '#89715b'),
      light: buildLightGobo(47),
      shaft: buildShaft(),
      spr: buildSprites(),
      dust: buildDust(),
      panes: makePanePath(),
      glass: makeGlassPath(),
      dynCtx: null
    };
  }
  function ensure(base) {
    if (!C) {
      C = build(base);
      C.dynCtx = C.dyn.getContext('2d');
    }
    return C;
  }

  function draw(f) {
    if (disposed || !f || !f.ctx) return;
    const ctx = f.ctx;
    const w = Number.isFinite(f.w) ? f.w : 0;
    const h = Number.isFinite(f.h) ? f.h : 0;
    if (!(w > 0) || !(h > 0)) return;
    const rawRect = f.rect;
    const rect = rawRect && Number.isFinite(rawRect.x) && Number.isFinite(rawRect.y)
      && Number.isFinite(rawRect.w) && Number.isFinite(rawRect.h)
      ? rawRect : { x: 0, y: 0, w, h };
    const tIn = Number.isFinite(f.t) ? f.t : 0;
    const still = !!f.still;
    if (!started) { started = true; simT = tIn; }
    else if (!still) {
      const dt = Number.isFinite(f.dt) ? clamp(f.dt, 0, 0.1) : 0;
      simT += dt;
    }
    const t = simT;
    const high = f.quality !== 'low';
    const progress = Number.isFinite(f.progress) ? clamp(f.progress, 0, 1) : 0;

    if (!(rect.w > 1) || !(rect.h > 1)) return;

    const S = ensure(f.images.cover || f.images.desk);
    const wind = sampleWind(t);
    const breath = wind.breath;
    const gust = wind.gust;
    const warm = 1 + 0.09 * progress;

    // 2) Everything below is authored in cover-photo pixels, mapped through rect.
    ctx.save();
    ctx.translate(rect.x, rect.y);
    ctx.scale(rect.w / IW, rect.h / IH);

    // ---- faint oblique sun shaft in the room air --------------------------------
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = (0.056 + 0.018 * breath) * warm;
    ctx.drawImage(S.shaft, 0, 0, IW, IH);
    ctx.restore();

    // ---- wood + paper: breathing sunlight, gated by the photo's own lit areas --
    const dctx = S.dynCtx;
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.globalCompositeOperation = 'source-over';
    dctx.globalAlpha = 1;
    dctx.clearRect(0, 0, DYN_W, DYN_H);
    dctx.globalCompositeOperation = 'lighter';
    const lx = Math.sin(t * 0.163 + 0.7) * 22 + Math.sin(t * 0.41 + 1.3) * 7;
    const ly = Math.sin(t * 0.19 + 1.5) * 10;
    const lrot = Math.sin(t * 0.147 + 0.2) * 0.016;
    const lscale = 1.17 + 0.025 * Math.sin(t * 0.23 + 0.9);
    dctx.save();
    dctx.translate(DYN_W * 0.5 + lx, DYN_H * 0.5 + ly);
    dctx.rotate(lrot);
    dctx.scale(lscale, lscale);
    dctx.drawImage(S.light, -GOBO_W * 0.5, -GOBO_H * 0.5);
    dctx.restore();
    if (high) {
      // second, smaller pass drifts on a slightly different phase for organic folds of light
      const lx2 = Math.sin(t * 0.21 + 2.4) * 18;
      const ly2 = Math.sin(t * 0.13 + 0.5) * 8;
      dctx.save();
      dctx.globalAlpha = 0.45;
      dctx.translate(DYN_W * 0.52 - lx2, DYN_H * 0.5 + ly2);
      dctx.rotate(-lrot * 1.4);
      dctx.scale(0.86, 0.86);
      dctx.drawImage(S.light, -GOBO_W * 0.5, -GOBO_H * 0.5);
      dctx.restore();
    }
    dctx.globalCompositeOperation = 'destination-in';
    dctx.drawImage(S.mask, 0, 0, DYN_W, DYN_H);
    dctx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = (0.36 + 0.07 * breath) * warm;
    ctx.drawImage(S.dyn, 0, 0, IW, IH);
    ctx.restore();

    // ---- wood + paper: real slanting canopy shadows, multiply darkens sunlit fibres --
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 346, IW, IH - 346);
    ctx.clip();
    ctx.globalCompositeOperation = 'multiply';
    const swayX = (wind.sway * 15 + Math.sin(t * 0.17 + 0.9) * 4);
    // far canopy layer: larger, softer, slower
    const dwA = IW * 1.15, dhA = IH * 1.15;
    ctx.save();
    ctx.globalAlpha = 0.8;
    ctx.translate(IW * 0.5 + swayX - 8, IH * 0.5 + Math.sin(t * 0.14 + 1.6) * 5 + 4);
    ctx.rotate(0.01 * Math.sin(t * 0.148 + 0.3) + 0.006);
    ctx.drawImage(S.shadowA, -dwA * 0.5, -dhA * 0.5, dwA, dhA);
    ctx.restore();
    // near canopy layer: tighter leaf shapes crossing the paper
    const dwB = IW * 1.04, dhB = IH * 1.04;
    ctx.save();
    ctx.globalAlpha = 0.64;
    ctx.translate(IW * 0.5 - swayX * 0.9 + 12, IH * 0.5 - Math.sin(t * 0.18 + 0.5) * 6 - 8);
    ctx.rotate(-0.012 * Math.sin(t * 0.175 + 1.1) - 0.004);
    ctx.drawImage(S.shadowB, -dwB * 0.5, -dhB * 0.5, dwB, dhB);
    ctx.restore();
    ctx.restore();

    // ---- window: breathing sun glare, drifting leaf-gap light, canopy shade -------
    ctx.save();
    ctx.clip(S.panes);
    // evening sun bloom tucked behind the trees at top-right
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = (0.31 + 0.12 * breath + 0.045 * Math.sin(t * 0.29 + 0.8)) * warm;
    const ss = 1 + 0.035 * Math.sin(t * 0.21 + 0.6);
    ctx.drawImage(S.spr.sun, 1464 - 175 * ss, 36 - 130 * ss, 350 * ss, 260 * ss);
    ctx.restore();
    // warm leaf-gap light sliding over the meadow and leaves
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.145 + 0.055 * breath;
    const wdx = Math.sin(t * 0.33 + 0.4) * 26 + Math.sin(t * 0.73 + 1.7) * 7;
    const wdy = Math.sin(t * 0.26 + 1.0) * 9;
    ctx.translate(IW * 0.53 + wdx, IH * 0.3 + wdy);
    ctx.rotate(0.02 * Math.sin(t * 0.24 + 0.3) + 0.02);
    ctx.drawImage(S.light, -IW * 0.37, -IH * 0.34, IW * 0.74, IH * 0.68);
    ctx.restore();
    // canopy shadow fluttering through the window opening
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.54;
    const ws = IW * 1.03 / GOBO_W;
    const ww = GOBO_W * ws, wh = GOBO_H * ws;
    const wsx = Math.sin(t * 0.35 + 0.3) * 24 + Math.sin(t * 0.81 + 1.2) * 9;
    ctx.translate(IW * 0.55 + wsx, IH * 0.22 + Math.sin(t * 0.29 + 0.7) * 7);
    ctx.rotate(0.024 * Math.sin(t * 0.26 + 1.0) - 0.022);
    ctx.drawImage(S.shadowB, -ww * 0.5, -wh * 0.5, ww, wh);
    ctx.restore();
    ctx.restore();

    // ---- water glass: slow, restrained specular drift and a small catch of light --
    ctx.save();
    ctx.clip(S.glass);
    ctx.globalCompositeOperation = 'screen';
    // broad soft reflection drifting across the glass wall
    const gx = 1402 + 20 * Math.sin(t * 0.142 + 0.6);
    const glintA = 0.085 + 0.095 * (0.5 + 0.5 * Math.sin(t * 0.197 + 1.1 + 0.35 * Math.sin(t * 0.37)));
    ctx.save();
    ctx.globalAlpha = clamp(glintA, 0, 1);
    ctx.translate(gx, 312);
    ctx.rotate(0.155 + 0.025 * Math.sin(t * 0.13));
    ctx.drawImage(S.spr.streak, -30, -112, 60, 224);
    ctx.restore();
    // thinner counter-streak near the right rim
    if (high) {
      ctx.save();
      ctx.globalAlpha = 0.07 + 0.06 * (0.5 + 0.5 * Math.sin(t * 0.163 + 2.6));
      ctx.translate(1478 + 5 * Math.sin(t * 0.11 + 0.9), 286);
      ctx.rotate(0.13);
      ctx.drawImage(S.spr.streak, -13, -82, 26, 164);
      ctx.restore();
    }
    // waterline catch (restrained, single soft spark; never a strobe)
    const p1 = 0.5 + 0.5 * Math.sin(t * 0.31 + 0.7 + 0.45 * Math.sin(t * 0.11));
    const p2 = 0.5 + 0.5 * Math.sin(t * 0.25 + 2.2 + 0.4 * Math.sin(t * 0.13));
    ctx.save();
    ctx.globalAlpha = 0.1 + 0.2 * p1 * p1 * p1;
    ctx.translate(1424 + 3 * Math.sin(t * 0.17), 335);
    ctx.drawImage(S.spr.spark, -26, -8, 52, 16);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.06 + 0.17 * p2 * p2 * p2;
    ctx.translate(1395, 232);
    ctx.rotate(-0.2);
    ctx.drawImage(S.spr.spark, -22, -5, 44, 10);
    ctx.restore();
    ctx.restore();

    // ---- a few tiny dust motes catching the slanting interior light -----------------
    const dustCount = high ? S.dust.length : 14;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const dsprite = S.spr.dust;
    for (let i = 0; i < dustCount; i++) {
      const d = S.dust[i];
      const x = d.x0 + d.ax * Math.sin(t * d.wx + d.px) + 0.45 * d.ax * Math.sin(t * d.sx + d.p2);
      const y = d.y0 + d.ay * Math.cos(t * d.wy + d.py) + 0.4 * d.ay * Math.sin(t * d.sy + d.p2 * 1.3);
      const cx = 1200 - 0.935 * (y - 280);
      const wid = 106 + 0.34 * (y - 280);
      const v = (x - cx) / wid;
      const corridor = Math.exp(-1.65 * v * v);
      if (corridor < 0.04) continue;
      const fy = smooth(328, 410, y) * (1 - smooth(790, 925, y));
      const along = 0.72 + 0.28 * Math.sin(t * 0.09 + y * 0.006 + 0.6);
      const tw = 0.55 + 0.45 * Math.sin(t * d.tw + d.tp);
      const vis = corridor * fy * along * tw;
      if (vis < 0.03) continue;
      const sz = d.size * 7.4;
      ctx.globalAlpha = clamp(vis * 0.52, 0, 0.68);
      ctx.drawImage(dsprite, x - sz * 0.5, y - sz * 0.5, sz, sz);
    }
    ctx.restore();

    ctx.restore();
  }

  function dispose() {
    disposed = true;
    if (C) {
      const canvases = [C.mask, C.dyn, C.shadowA, C.shadowB, C.light, C.shaft,
        C.spr && C.spr.sun, C.spr && C.spr.streak, C.spr && C.spr.spark, C.spr && C.spr.dust];
      for (let i = 0; i < canvases.length; i++) {
        const cv = canvases[i];
        if (cv) { try { cv.width = 0; cv.height = 0; } catch (e) { /* ignore */ } }
      }
      if (C.spr) { C.spr.sun = C.spr.streak = C.spr.spark = C.spr.dust = null; }
      C.dust.length = 0;
      C.dynCtx = null;
      C = null;
    }
  }

  return { draw, dispose };
}
