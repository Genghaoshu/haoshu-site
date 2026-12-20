// Chapter 2 — "雾里的故事"
// A fogged window over an empty rainy lane. Wiping the glass reveals another
// life: a red umbrella and a train crossing the viaduct. Pure Canvas 2D,
// no listeners, no timers, no external assets beyond images.empty / images.lane.

const TAU = Math.PI * 2;
const SRC_W = 1672, SRC_H = 941;
const UMBRELLA = { u: .614, v: .64 };
const HEAL_TAU = 7;          // seconds for wiped glass to fog back over
const DECAY_STEP = .12;       // heap-read cadence for the mask

// Region (in 1672x941 art pixels) where the viaduct is rebuilt from images.empty
// and the animated train is drawn. The two artworks are registered in this area.
const BR = { x0: 918, y0: 380, x1: 1378, y1: 492 };
const PS = 2;                 // plate supersampling
const CAR = { sx: 1048, sy: 416, sw: 133, sh: 40 };
const CAR_PERIOD = 128;       // source pixels between carriage origins
const TRAIN_SPEED = 15.5;     // source pixels / second, drifting left
const TRAIN_CLIP = { x0: 946, y0: 407, x1: 1314, y1: 458 };

const EAVES = [
  { u: .056, v: .186, period: 5.6, off: 1.1, fall: .58, size: .82 },
  { u: .108, v: .248, period: 7.1, off: 4.2, fall: .62, size: .94 },
  { u: .173, v: .309, period: 8.4, off: 2.6, fall: .6, size: 1.06 },
  { u: .228, v: .356, period: 6.3, off: 5.3, fall: .5, size: 1.16 },
  { u: .372, v: .338, period: 6.8, off: .4, fall: .4, size: .74 }
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (v, n) => ((v % n) + n) % n;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const isReady = img => !!(img && (img.naturalWidth || img.width) > 0);

function seedRandom(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function canvas2d(w, h, readFrequently) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return { c, g: c.getContext("2d", readFrequently ? { willReadFrequently: true } : undefined) };
}

function roundRect(g, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

// ---------------------------------------------------------------------------
// Shared, resolution-independent sprites (created lazily once per page)

let shared = null;

function makeBrush(g) {
  const s = 128, c = canvas2d(s, s), b = c.g;
  const grd = b.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, "rgba(0,0,0,1)");
  grd.addColorStop(.5, "rgba(0,0,0,1)");
  grd.addColorStop(.66, "rgba(0,0,0,.94)");
  grd.addColorStop(.79, "rgba(0,0,0,.66)");
  grd.addColorStop(.9, "rgba(0,0,0,.3)");
  grd.addColorStop(.97, "rgba(0,0,0,.07)");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  b.fillStyle = grd;
  b.fillRect(0, 0, s, s);
  return c.c;
}

function makeWisp(seed, variant) {
  const W = 480, H = 170;
  const { c, g } = canvas2d(W, H);
  const rnd = seedRandom(seed);
  const strands = 3 + (variant & 1);
  for (let s = 0; s < strands; s++) {
    const cy = H * (.5 + (rnd() - .5) * .3);
    const amp = 9 + rnd() * 19;
    const phase = rnd() * TAU;
    const freq = .85 + rnd() * .9;
    const len = 290 + rnd() * 130;
    const start = 24 + rnd() * 46;
    const n = 38;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const env = Math.pow(Math.sin(Math.PI * t), .8);
      const x = start + t * len;
      const y = cy + Math.sin(t * freq * TAU + phase) * amp * env + (s - 1.5) * 6 * env;
      const rx = (20 + rnd() * 30) * (.5 + env * .8);
      const ry = (3.6 + rnd() * 6.2) * (.5 + env * .7);
      const a = (.088 + rnd() * .07) * (.3 + env * .8);
      g.save();
      g.translate(x, y);
      g.scale(1, ry / rx);
      const grd = g.createRadialGradient(0, 0, 0, 0, 0, rx);
      grd.addColorStop(0, `rgba(214,235,235,${a.toFixed(3)})`);
      grd.addColorStop(.52, `rgba(198,224,226,${(a * .55).toFixed(3)})`);
      grd.addColorStop(1, "rgba(190,218,222,0)");
      g.fillStyle = grd;
      g.beginPath();
      g.arc(0, 0, rx, 0, TAU);
      g.fill();
      g.restore();
    }
  }
  // A few fine filaments with a slightly brighter core.
  for (let s = 0; s < 2; s++) {
    const cy = H * (.5 + (rnd() - .5) * .26);
    const amp = 7 + rnd() * 13;
    const phase = rnd() * TAU;
    const freq = 1.1 + rnd() * .8;
    const len = 240 + rnd() * 130;
    const start = 48 + rnd() * 50;
    for (let i = 0; i < 30; i++) {
      const t = i / 29;
      const env = Math.sin(Math.PI * t);
      const x = start + t * len;
      const y = cy + Math.sin(t * freq * TAU + phase) * amp * env;
      const rx = 11 + rnd() * 13;
      const ry = 2.2 + rnd() * 2.6;
      const a = (.056 + rnd() * .044) * (.35 + env * .7);
      g.save();
      g.translate(x, y);
      g.scale(1, ry / rx);
      const grd = g.createRadialGradient(0, 0, 0, 0, 0, rx);
      grd.addColorStop(0, `rgba(226,242,240,${a.toFixed(3)})`);
      grd.addColorStop(.5, `rgba(212,235,234,${(a * .5).toFixed(3)})`);
      grd.addColorStop(1, "rgba(206,230,232,0)");
      g.fillStyle = grd;
      g.beginPath();
      g.arc(0, 0, rx, 0, TAU);
      g.fill();
      g.restore();
    }
  }
  return c;
}

function makeDropSprite(elongated) {
  const W = 64, H = elongated ? 96 : 64;
  const { c, g } = canvas2d(W, H);
  g.translate(W / 2, H / 2);
  if (elongated) g.scale(1, 1.42);
  const r = 21;
  // refracted shadow on the far side
  let grd = g.createRadialGradient(r * .22, r * .26, 0, r * .22, r * .26, r * 1.25);
  grd.addColorStop(0, "rgba(4,18,22,.34)");
  grd.addColorStop(.6, "rgba(4,18,22,.12)");
  grd.addColorStop(1, "rgba(4,18,22,0)");
  g.fillStyle = grd;
  g.beginPath();
  g.arc(r * .22, r * .26, r * 1.25, 0, TAU);
  g.fill();
  // lens body: bright rim, cooler interior
  grd = g.createRadialGradient(-r * .32, -r * .36, r * .04, 0, 0, r);
  grd.addColorStop(0, "rgba(248,255,255,.7)");
  grd.addColorStop(.22, "rgba(214,238,238,.34)");
  grd.addColorStop(.6, "rgba(132,178,184,.12)");
  grd.addColorStop(.86, "rgba(12,40,46,.26)");
  grd.addColorStop(.96, "rgba(224,246,246,.3)");
  grd.addColorStop(1, "rgba(230,250,250,0)");
  g.fillStyle = grd;
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.fill();
  // specular glint
  g.beginPath();
  g.arc(-r * .32, -r * .36, Math.max(2.5, r * .2), 0, TAU);
  g.fillStyle = "rgba(255,255,255,.92)";
  g.fill();
  // lower rim caustic
  g.beginPath();
  g.arc(0, 0, r * .7, .35, 1.4);
  g.strokeStyle = "rgba(232,250,250,.42)";
  g.lineWidth = Math.max(1.2, r * .12);
  g.lineCap = "round";
  g.stroke();
  return c;
}

function makeGlint() {
  const { c, g } = canvas2d(240, 72);
  const grd = g.createRadialGradient(120, 36, 0, 120, 36, 120);
  grd.addColorStop(0, "rgba(238,252,252,.95)");
  grd.addColorStop(.16, "rgba(214,242,242,.62)");
  grd.addColorStop(.42, "rgba(176,220,224,.24)");
  grd.addColorStop(1, "rgba(150,205,212,0)");
  g.save();
  g.translate(120, 36);
  g.scale(1, .3);
  g.translate(-120, -36);
  g.fillStyle = grd;
  g.fillRect(0, 0, 240, 72);
  g.restore();
  // short specular streak
  const ln = g.createLinearGradient(36, 0, 204, 0);
  ln.addColorStop(0, "rgba(240,255,255,0)");
  ln.addColorStop(.5, "rgba(240,255,255,.85)");
  ln.addColorStop(1, "rgba(240,255,255,0)");
  g.fillStyle = ln;
  g.fillRect(36, 34.4, 168, 2.4);
  return c;
}

function ensureShared() {
  if (shared) return shared;
  shared = {
    brush: makeBrush(),
    wisps: [makeWisp(3719, 0), makeWisp(9021, 1), makeWisp(5517, 2)],
    dropRound: makeDropSprite(false),
    dropLong: makeDropSprite(true),
    glint: makeGlint(),
    dewDrops: [
      { v: .452, o: .22, s: .0060, a: .50, sc: .34, w: 0 },
      { v: .512, o: .68, s: .0068, a: .46, sc: .40, w: 1 },
      { v: .566, o: .41, s: .0078, a: .40, sc: .32, w: 2 },
      { v: .352, o: .52, s: .0086, a: .32, sc: .27, w: 1 },
      { v: .618, o: .08, s: .0114, a: .36, sc: .36, w: 2 },
      { v: .676, o: .58, s: .0128, a: .38, sc: .40, w: 0 },
      { v: .736, o: .86, s: .0150, a: .34, sc: .35, w: 1 },
      { v: .796, o: .33, s: .0170, a: .30, sc: .42, w: 2 },
      { v: .858, o: .72, s: .0210, a: .26, sc: .52, w: 0 },
      { v: .925, o: .16, s: .0240, a: .22, sc: .56, w: 1 },
      { v: .895, o: .50, s: .0190, a: .18, sc: .38, w: 2 }
    ]
  };
  return shared;
}

// ---------------------------------------------------------------------------

export function create() {
  let mask = null, mctx = null, mw = 0, mh = 0, maskScale = 1;
  let alt = null, actx = null, comb = null, cctx = null, layerW = 0, layerH = 0;
  let plate = null, pctx = null, plateBg = null, plateVeil = null;
  let carSprite = null, pw = 0, ph = 0;
  let bufKey = "", bufW = 0, bufH = 0;
  let coolWash = null, vignette = null, topHaze = null;
  let dewDrops = [], lowQ = false;
  let wipedDirty = false, decayAcc = 0;
  let prevDown = false, lastMX = 0, lastMY = 0, hasLast = false;
  let pVis = 0;
  let frozenT = null;
  let lastEmpty = null, lastLane = null;
  let disposed = false;

  function ensurePlate(empty, lane) {
    if (lastEmpty === empty && lastLane === lane) return;
    lastEmpty = empty; lastLane = lane;
    plateBg = null; carSprite = null; plate = null; pctx = null; plateVeil = null;
    if (!empty || !lane) { lastEmpty = null; lastLane = null; return; }
    pw = Math.round((BR.x1 - BR.x0) * PS);
    ph = Math.round((BR.y1 - BR.y0) * PS);

    // Clean bridge plate taken from images.empty; edges feathered so it melts
    // into the lane image where the two artworks are registered.
    const bg = canvas2d(pw, ph);
    bg.g.imageSmoothingEnabled = true;
    bg.g.imageSmoothingQuality = "high";
    bg.g.drawImage(empty, BR.x0, BR.y0, BR.x1 - BR.x0, BR.y1 - BR.y0, 0, 0, pw, ph);
    const edgeX = 26 * PS, edgeY = 24 * PS;
    bg.g.globalCompositeOperation = "destination-in";
    let gx = bg.g.createLinearGradient(0, 0, pw, 0);
    gx.addColorStop(0, "rgba(0,0,0,0)");
    gx.addColorStop(edgeX / pw, "rgba(0,0,0,1)");
    gx.addColorStop(1 - edgeX / pw, "rgba(0,0,0,1)");
    gx.addColorStop(1, "rgba(0,0,0,0)");
    bg.g.fillStyle = gx;
    bg.g.fillRect(0, 0, pw, ph);
    let gy = bg.g.createLinearGradient(0, 0, 0, ph);
    gy.addColorStop(0, "rgba(0,0,0,0)");
    gy.addColorStop(edgeY / ph, "rgba(0,0,0,1)");
    gy.addColorStop(1 - edgeY / ph, "rgba(0,0,0,1)");
    gy.addColorStop(1, "rgba(0,0,0,0)");
    bg.g.fillStyle = gy;
    bg.g.fillRect(0, 0, pw, ph);
    plateBg = bg.c;

    // Carriage sprite cut from the lane artwork, with the sky removed.
    const cs = canvas2d(CAR.sw * 2, CAR.sh * 2);
    cs.g.scale(2, 2);
    cs.g.imageSmoothingEnabled = true;
    cs.g.imageSmoothingQuality = "high";
    cs.g.drawImage(lane, CAR.sx, CAR.sy, CAR.sw, CAR.sh, 0, 0, CAR.sw, CAR.sh);
    cs.g.globalCompositeOperation = "destination-in";
    cs.g.fillStyle = "#fff";
    // One compound silhouette (all sub-paths share the same winding) so the
    // destination-in pass keeps body, skirt and wheels together.
    const sx0 = 3.2, sy0 = 5.4, sw = CAR.sw - 6.4, sh = 28.5, rr = 4.2;
    cs.g.beginPath();
    cs.g.moveTo(sx0 + rr, sy0);
    cs.g.arcTo(sx0 + sw, sy0, sx0 + sw, sy0 + sh, rr);
    cs.g.arcTo(sx0 + sw, sy0 + sh, sx0, sy0 + sh, rr);
    cs.g.arcTo(sx0, sy0 + sh, sx0, sy0, rr);
    cs.g.arcTo(sx0, sy0, sx0 + sw, sy0, rr);
    cs.g.closePath();
    cs.g.rect(11, 31, CAR.sw - 22, 5);
    cs.g.moveTo(23 + 7.2, 35.4);
    cs.g.ellipse(23, 35.4, 7.2, 3.8, 0, 0, TAU);
    cs.g.moveTo(CAR.sw - 23 + 7.2, 35.4);
    cs.g.ellipse(CAR.sw - 23, 35.4, 7.2, 3.8, 0, 0, TAU);
    cs.g.fill();
    carSprite = cs.c;

    const p = canvas2d(pw, ph);
    pctx = p.g;
    pctx.imageSmoothingEnabled = true;
    pctx.imageSmoothingQuality = "high";
    plate = p.c;

    // Soft radial mist veil so carriages dissolve into the right-hand haze.
    plateVeil = pctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    plateVeil.addColorStop(0, "rgba(164,181,178,.88)");
    plateVeil.addColorStop(.5, "rgba(162,180,178,.56)");
    plateVeil.addColorStop(1, "rgba(160,178,177,0)");
  }

  function paintPlate(at) {
    if (!pctx || !plateBg || !carSprite) return;
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    pctx.globalCompositeOperation = "source-over";
    pctx.globalAlpha = 1;
    pctx.clearRect(0, 0, pw, ph);
    pctx.drawImage(plateBg, 0, 0);
    pctx.save();
    pctx.beginPath();
    pctx.rect((TRAIN_CLIP.x0 - BR.x0) * PS, (TRAIN_CLIP.y0 - BR.y0) * PS,
      (TRAIN_CLIP.x1 - TRAIN_CLIP.x0) * PS, (TRAIN_CLIP.y1 - TRAIN_CLIP.y0) * PS);
    pctx.clip();
    const phase = mod(at * TRAIN_SPEED, CAR_PERIOD);
    const first = 1049 - phase;
    const scale = PS;
    for (let k = -1; k <= 5; k++) {
      const left = first + k * CAR_PERIOD;
      if (left > TRAIN_CLIP.x1 + 4 || left + CAR.sw < TRAIN_CLIP.x0 - 4) continue;
      pctx.drawImage(carSprite, (left - BR.x0) * scale, (CAR.sy - BR.y0) * scale,
        CAR.sw * scale, CAR.sh * scale);
    }
    pctx.restore();
    // Soft fog bank covering the right end of the track.
    pctx.save();
    pctx.translate((1297 - BR.x0) * PS, (436 - BR.y0) * PS);
    pctx.scale(72 * PS, 48 * PS);
    pctx.fillStyle = plateVeil;
    pctx.fillRect(-1, -1, 2, 2);
    pctx.restore();
  }

  function ensureBuffers(f) {
    const w = f.w, h = f.h;
    const quality = f.quality === "low" ? "low" : "high";
    const key = Math.round(w) + "x" + Math.round(h) + "|" + quality;
    if (key === bufKey && mask && alt) return;
    const oldMask = mask;
    bufKey = key; bufW = w; bufH = h; lowQ = quality === "low";
    const dpr = clamp(+f.dpr || 1, 1, 2);
    const layerBudget = lowQ ? 700000 : 2000000;
    const maskBudget = lowQ ? 170000 : 480000;
    const ls = clamp(Math.min(dpr, Math.sqrt(layerBudget / (w * h))), .45, 2);
    const ms = clamp(Math.min(ls, Math.sqrt(maskBudget / (w * h))), .32, 1.5);
    layerW = Math.max(1, Math.round(w * ls));
    layerH = Math.max(1, Math.round(h * ls));
    mw = Math.max(1, Math.round(w * ms));
    mh = Math.max(1, Math.round(h * ms));
    maskScale = mw / w;
    layerW = Math.max(1, layerW);
    layerH = Math.max(1, layerH);

    // Wipe/fog mask: opaque white = fogged, destination-out erases.
    const nm = canvas2d(mw, mh, true);
    const nmg = nm.g;
    if (oldMask) {
      nmg.imageSmoothingEnabled = true;
      nmg.imageSmoothingQuality = "high";
      nmg.drawImage(oldMask, 0, 0, mw, mh);
      if (oldMask.width) { oldMask.width = 0; oldMask.height = 0; }
    } else {
      nmg.fillStyle = "#fff";
      nmg.fillRect(0, 0, mw, mh);
      wipedDirty = false;
    }
    mask = nm.c; mctx = nmg;

    const na = canvas2d(layerW, layerH);
    alt = na.c; actx = na.g;
    const nc = canvas2d(mw, mh);
    comb = nc.c; cctx = nc.g;

    // Display-space gradients (rebuilt for each canvas size).
    {
      coolWash = f.ctx.createLinearGradient(0, 0, 0, h);
      coolWash.addColorStop(0, "rgba(72,148,156,.15)");
      coolWash.addColorStop(.42, "rgba(38,108,118,.085)");
      coolWash.addColorStop(.74, "rgba(12,58,68,.08)");
      coolWash.addColorStop(1, "rgba(3,22,28,.27)");

      topHaze = f.ctx.createLinearGradient(0, 0, 0, h * .36);
      topHaze.addColorStop(0, "rgba(196,224,226,.11)");
      topHaze.addColorStop(1, "rgba(196,224,226,0)");

      vignette = f.ctx.createRadialGradient(w * .5, h * .46, Math.min(w, h) * .3,
        w * .5, h * .46, Math.hypot(w, h) * .64);
      vignette.addColorStop(0, "rgba(2,12,16,0)");
      vignette.addColorStop(.62, "rgba(2,14,18,.16)");
      vignette.addColorStop(1, "rgba(1,10,13,.5)");
    }

    // Static glass dew layout for this canvas size.
    const rnd = seedRandom(7103 + Math.round(w) * 7 + Math.round(h) * 13);
    const count = lowQ ? clamp(Math.round(w * h / 38000), 10, 26) : clamp(Math.round(w * h / 17000), 18, 62);
    const ds = clamp(Math.min(w, h) / 720, .72, 1.25);
    dewDrops = [];
    for (let i = 0; i < count; i++) {
      let x, y;
      const zone = rnd();
      if (zone < .56) {
        x = rnd() < .5 ? rnd() * rnd() * w * .2 : w - rnd() * rnd() * w * .2;
        y = rnd() * h;
      } else if (zone < .8) {
        x = rnd() * w;
        y = rnd() < .5 ? rnd() * rnd() * h * .18 : h - rnd() * rnd() * h * .18;
      } else {
        x = rnd() * w;
        y = rnd() * h;
      }
      const r = (.55 + rnd() * rnd() * 2.15) * ds;
      dewDrops.push({
        x, y, r,
        long: r > 1.15 * ds && rnd() < .3,
        rot: (rnd() - .5) * .22,
        a: .28 + rnd() * .42
      });
    }
  }

  function stamp(mx, my, r, halo) {
    if (!mctx) return;
    mctx.globalCompositeOperation = "destination-out";
    if (halo) {
      mctx.globalAlpha = .4;
      const hr = r * 1.36;
      mctx.drawImage(shared.brush, mx - hr, my - hr, hr * 2, hr * 2);
    }
    mctx.globalAlpha = 1;
    mctx.drawImage(shared.brush, mx - r, my - r, r * 2, r * 2);
  }

  function updatePointer(f) {
    const p = f.pointer;
    if (!p || !p.down || !mctx) {
      prevDown = false; hasLast = false;
      return;
    }
    let px = +p.x, py = +p.y;
    if (!Number.isFinite(px) || !Number.isFinite(py)) { prevDown = false; hasLast = false; return; }
    px = clamp(px, 0, f.w); py = clamp(py, 0, f.h);
    const rCss = clamp(f.w * .047, 42, 67);
    const mx = px * maskScale, my = py * maskScale;
    const r = rCss * maskScale;
    if (!prevDown || !hasLast) {
      stamp(mx, my, r, true);
      prevDown = true; hasLast = true; lastMX = mx; lastMY = my;
    } else {
      const dx = mx - lastMX, dy = my - lastMY;
      const dist = Math.hypot(dx, dy);
      if (dist > .15) {
        const spacing = Math.max(1.1, r * .28);
        const n = Math.min(340, Math.ceil(dist / spacing));
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          stamp(lastMX + dx * t, lastMY + dy * t, r, n < 14 || (i & 3) === 0);
        }
      }
      // Keep erasing under a held pointer every frame.
      stamp(mx, my, r, dist > .15);
      lastMX = mx; lastMY = my;
    }
    wipedDirty = true;
  }

  function decayMask(dt, still) {
    if (still || !wipedDirty || !mctx) { if (still) decayAcc = 0; return; }
    if (!(dt > 0)) return;
    decayAcc += dt;
    if (decayAcc < DECAY_STEP) return;
    const step = Math.min(decayAcc, .45);
    decayAcc = 0;
    const img = mctx.getImageData(0, 0, mw, mh);
    const d = img.data;
    const k = Math.exp(-step / HEAL_TAU);
    let any = false;
    for (let i = 3; i < d.length; i += 4) {
      const a = d[i];
      if (a < 255) {
        const next = 255 - (255 - a) * k;
        if (next >= 253.5) d[i] = 255;
        else { d[i] = Math.ceil(next); any = true; }
      }
    }
    mctx.putImageData(img, 0, 0);
    if (!any) wipedDirty = false;
  }

  function coverRect(w, h) {
    const s = Math.max(w / SRC_W, h / SRC_H);
    const rw = SRC_W * s, rh = SRC_H * s;
    return { x: (w - rw) / 2, y: (h - rh) / 2, w: rw, h: rh };
  }

  function drawAlt(ctx, f, rect, empty, lane, at) {
    actx.setTransform(1, 0, 0, 1, 0, 0);
    actx.globalCompositeOperation = "source-over";
    actx.globalAlpha = 1;
    actx.clearRect(0, 0, layerW, layerH);
    actx.imageSmoothingEnabled = true;
    actx.imageSmoothingQuality = lowQ ? "medium" : "high";
    const lx = rect.x / f.w * layerW, ly = rect.y / f.h * layerH;
    const lw = rect.w / f.w * layerW, lh = rect.h / f.h * layerH;
    actx.drawImage(lane, lx, ly, lw, lh);

    if (carSprite && plate) {
      paintPlate(at);
      const dx = lx + BR.x0 / SRC_W * lw, dy = ly + BR.y0 / SRC_H * lh;
      const dw = (BR.x1 - BR.x0) / SRC_W * lw, dh = (BR.y1 - BR.y0) / SRC_H * lh;
      actx.drawImage(plate, 0, 0, pw, ph, dx, dy, dw, dh);
    }

    if (pVis < .999) {
      cctx.setTransform(1, 0, 0, 1, 0, 0);
      cctx.globalCompositeOperation = "source-over";
      cctx.globalAlpha = 1;
      cctx.clearRect(0, 0, mw, mh);
      cctx.drawImage(mask, 0, 0);
      if (pVis > .0005) {
        const cx = (rect.x + UMBRELLA.u * rect.w) / f.w * mw;
        const cy = (rect.y + UMBRELLA.v * rect.h) / f.h * mh;
        const diag = Math.hypot(mw, mh);
        const rx = Math.max(cx, mw - cx), ry = Math.max(cy, mh - cy);
        const rFull = Math.hypot(rx, ry) + diag * .06;
        const tx = (rect.x + .80 * rect.w) / f.w * mw;
        const ty = (rect.y + .445 * rect.h) / f.h * mh;
        const dTrain = Math.hypot(tx - cx, ty - cy) + diag * .015;
        let R;
        if (pVis < .6) R = dTrain * Math.pow(pVis / .6, 1.32);
        else R = dTrain + (rFull - dTrain) * ((pVis - .6) / .4);
        const feather = Math.max(diag * .035, R * .45);
        const rOuter = R + feather;
        const rInner = Math.max(0, R - feather * .15);
        const k = clamp(rInner / Math.max(rOuter, 1e-3), 0, .98);
        const grd = cctx.createRadialGradient(cx, cy, 0, cx, cy, rOuter);
        grd.addColorStop(0, "rgba(0,0,0,1)");
        grd.addColorStop(k, "rgba(0,0,0,1)");
        grd.addColorStop(k + (1 - k) * .45, `rgba(0,0,0,${(1 - (1 - k) * .45 - .1).toFixed(3)})`);
        grd.addColorStop(1, "rgba(0,0,0,0)");
        cctx.globalCompositeOperation = "destination-out";
        cctx.fillStyle = grd;
        cctx.fillRect(0, 0, mw, mh);
      }
      // comb holds the residual fog alpha (opaque = hidden); erase the lane
      // layer wherever fog remains, leaving cleared glass untouched.
      actx.globalCompositeOperation = "destination-out";
      actx.imageSmoothingEnabled = true;
      actx.imageSmoothingQuality = "high";
      actx.drawImage(comb, 0, 0, mw, mh, 0, 0, layerW, layerH);
      actx.globalCompositeOperation = "source-over";
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = lowQ ? "low" : "high";
    ctx.drawImage(alt, 0, 0, layerW, layerH, 0, 0, f.w, f.h);
  }

  function drawFog(ctx, rect, w, h, at, low) {
    const list = shared.dewDrops;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    for (let i = 0; i < list.length; i++) {
      if (low && (i === 2 || i === 4 || i === 10)) continue;
      const d = list[i];
      const sprite = shared.wisps[d.w];
      const ww = w * d.sc * (low ? .92 : 1);
      const wh = ww * (170 / 480);
      const ph = mod(d.o + at * d.s, 1);
      const x = -ww * .72 + ph * (w + ww * 1.44) + Math.sin(at * .11 + d.o * TAU) * w * .012;
      const y = rect.y + d.v * rect.h - wh * .5 + Math.sin(at * .17 + d.o * 9) * h * .006;
      const breath = .78 + .22 * Math.sin(at * (.17 + d.o * .07) + d.o * 17);
      const damp = 1 - pVis * (d.v < .6 ? .22 : .44);
      const alpha = d.a * breath * damp * (low ? .9 : 1);
      if (alpha <= .004) continue;
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite, x, y, ww, wh);
    }
    ctx.restore();
  }

  function drawDistanceHaze(ctx, rect, w, h, at) {
    const cx = rect.x + .63 * rect.w + Math.sin(at * .05) * w * .006;
    const cy = rect.y + .465 * rect.h;
    const r = Math.max(w, h) * .42;
    const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grd.addColorStop(0, "rgba(190,220,222,.17)");
    grd.addColorStop(.4, "rgba(170,206,211,.08)");
    grd.addColorStop(1, "rgba(160,200,206,0)");
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function drawRailGlint(ctx, rect, w, h, at, low) {
    const period = low ? 11.5 : 10.2;
    const tt = mod(at + 6.3, period);
    const dur = 1.05;
    if (tt > dur) return;
    const p = tt / dur;
    const amp = Math.sin(Math.PI * p);
    if (amp <= .01) return;
    const u = .578 + .232 * p;
    const x = rect.x + u * rect.w;
    const y = rect.y + .467 * rect.h;
    const gw = Math.max(58, rect.w * .115), gh = Math.max(10, rect.h * .04);
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.translate(x, y);
    ctx.rotate(.008);
    ctx.globalAlpha = .58 * amp;
    ctx.drawImage(shared.glint, -gw / 2, -gh / 2, gw, gh);
    ctx.globalAlpha = .2 * amp;
    ctx.fillStyle = "rgba(224,246,246,1)";
    ctx.fillRect(-gw * .3, -Math.max(.6, h * .0008), gw * .6, Math.max(1.2, h * .0018));
    ctx.restore();
  }

  function drawDrips(ctx, rect, w, h, at) {
    const s = clamp(rect.w / SRC_W, .62, 1.22);
    ctx.save();
    for (let i = 0; i < EAVES.length; i++) {
      const e = EAVES[i];
      const x = rect.x + e.u * rect.w;
      const y = rect.y + e.v * rect.h;
      if (x < -24 || x > w + 24 || y < -16 || y > h * .82) continue;
      const cyc = mod(at + e.off, e.period);
      const fallDur = .62;
      const hangDur = e.period - fallDur;
      const r0 = 1.45 * s * e.size;
      if (cyc < hangDur) {
        const g = cyc / hangDur;
        const grow = smooth(.08, .92, g);
        const r = r0 * (.42 + .58 * grow);
        // tiny dark lip shadow + bead highlight
        ctx.globalAlpha = .34 * smooth(0, .25, g);
        ctx.fillStyle = "rgba(7,20,18,1)";
        ctx.beginPath();
        ctx.ellipse(x + .5 * s, y + .8 * s, r * 1.15, r * 1.35, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = .82 * smooth(.05, .45, g);
        ctx.fillStyle = "rgba(224,245,243,1)";
        ctx.beginPath();
        ctx.ellipse(x, y + r * .45, r * .78, r * (1.1 + .5 * grow), 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = .9 * grow;
        ctx.fillStyle = "rgba(255,255,255,1)";
        ctx.beginPath();
        ctx.arc(x - r * .24, y + r * .2, Math.max(.45, r * .3), 0, TAU);
        ctx.fill();
      } else {
        const p = (cyc - hangDur) / fallDur;
        const dy = h * e.fall * p * p;
        const fade = Math.pow(1 - p, .55);
        const stretch = 1.5 + p * 2.2;
        const r = r0 * (.85 + p * .35);
        const dx = x + Math.sin(p * 5 + i) * .7 * s;
        // faint wet trail above the falling drop
        ctx.globalAlpha = .22 * fade;
        ctx.fillStyle = "rgba(222,244,244,1)";
        ctx.beginPath();
        ctx.ellipse(dx, y + dy - r * stretch * 2.4, r * .38, r * stretch * 1.5, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = .72 * fade;
        ctx.fillStyle = "rgba(206,234,236,1)";
        ctx.beginPath();
        ctx.ellipse(dx, y + dy, r * .72, r * stretch, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = .9 * fade;
        ctx.fillStyle = "rgba(250,255,255,1)";
        ctx.beginPath();
        ctx.ellipse(dx - r * .2, y + dy - r * stretch * .28, Math.max(.42, r * .26), r * .62, 0, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawGlassDew(ctx, w, h, at, low) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    // static fine condensation beads
    for (let i = 0; i < dewDrops.length; i++) {
      const d = dewDrops[i];
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot);
      ctx.globalAlpha = d.a;
      const sp = d.long ? shared.dropLong : shared.dropRound;
      const sz = d.r * 3.9;
      if (d.long) ctx.drawImage(sp, -sz * .5, -sz * .75, sz, sz * 1.5);
      else ctx.drawImage(sp, -sz * .5, -sz * .5, sz, sz);
      ctx.restore();
    }
    // two slow, intermittent droplets sliding down the pane
    const runs = low ? 1 : 2;
    const ds = clamp(Math.min(w, h) / 720, .72, 1.2);
    for (let i = 0; i < runs; i++) {
      const period = 17 + i * 6;
      const cyc = mod(at + 3.4 + i * 7.1, period) / period;
      if (cyc > .62) continue;
      const p = cyc / .62;
      const hold = smooth(0, .18, p);
      const slide = smooth(.18, .88, p);
      const fade = smooth(.82, 1, p);
      const x0 = w * (i === 0 ? .155 : .845) + Math.sin(p * 8 + i) * 2.2 * ds;
      const x = x0 + Math.sin(slide * 5 + i * 2) * 1.4 * ds;
      const y0 = h * (i === 0 ? .14 : .24);
      const len = h * (i === 0 ? .17 : .12);
      const y = y0 + len * slide;
      const a = hold * (1 - fade);
      if (a <= .01) continue;
      // thin wet track
      const track = ctx.createLinearGradient(0, y0, 0, y);
      track.addColorStop(0, "rgba(206,234,236,0)");
      track.addColorStop(.7, `rgba(206,234,236,${(.1 * a).toFixed(3)})`);
      track.addColorStop(1, `rgba(224,246,246,${(.2 * a).toFixed(3)})`);
      ctx.strokeStyle = track;
      ctx.lineWidth = 1.2 * ds;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(x0 - Math.sin(slide * 5 + i * 2) * 1.2 * ds, (y0 + y) / 2, x, y);
      ctx.stroke();
      ctx.globalAlpha = .88 * a;
      const sz = 5.6 * ds;
      ctx.drawImage(shared.dropLong, x - sz * .5, y - sz * .68, sz, sz * 1.5);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function draw(f) {
    const ctx = f && f.ctx;
    if (disposed || !ctx || !(f.w > 0) || !(f.h > 0)) return;
    ensureShared();
    ensureBuffers(f);
    const w = f.w, h = f.h;
    const still = !!f.still;
    const dt = clamp(Number.isFinite(f.dt) ? f.dt : 0, 0, .1);

    // Ambient time freezes while still (pause / reduced motion / export).
    if (!still) {
      if (Number.isFinite(f.t)) frozenT = f.t;
      else frozenT = (frozenT === null ? 0 : frozenT) + dt;
    } else if (frozenT === null) {
      frozenT = Number.isFinite(f.t) ? f.t : 0;
    }
    const at = frozenT === null ? 0 : frozenT;

    pVis = clamp(Number.isFinite(f.progress) ? f.progress : 0, 0, 1);

    updatePointer(f);
    decayMask(dt, still);

    const images = f.images || {};
    const empty = isReady(images.empty) ? images.empty : null;
    const lane = isReady(images.lane) ? images.lane : null;
    if (empty && lane) ensurePlate(empty, lane);
    else if (lastEmpty || lastLane) { lastEmpty = null; lastLane = null; if (plate) { plate.width = plate.height = 0; } plate = null; pctx = null; plateBg = null; carSprite = null; }

    let rect = f.rect;
    if (!rect || !Number.isFinite(rect.x) || !Number.isFinite(rect.y) || !(rect.w > 0) || !(rect.h > 0)) {
      rect = coverRect(w, h);
    }

    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = lowQ ? "low" : "high";

    // Cold cyan grade stays under the alternate layer so the remembered world
    // keeps its own warmer, clearer palette.
    ctx.fillStyle = coolWash;
    ctx.fillRect(0, 0, w, h);

    // A milky layer of condensation is lost under the same brush as the memory.
    ctx.fillStyle = 'rgba(176,195,191,.105)';
    ctx.fillRect(0,0,w,h);

    // 2. Revealed other life (wipes + recalled progress).
    if (lane && (pVis > .0008 || wipedDirty)) {
      drawAlt(ctx, f, rect, empty, lane, at);
    }

    // 3. Shared weather, light and glass.
    drawDistanceHaze(ctx, rect, w, h, at);
    drawFog(ctx, rect, w, h, at, lowQ);
    drawRailGlint(ctx, rect, w, h, at, lowQ);
    drawDrips(ctx, rect, w, h, at);
    drawGlassDew(ctx, w, h, at, lowQ);

    // 4. Finish: top mist bloom and lens vignette.
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = topHaze;
    ctx.fillRect(0, 0, w, h * .36);
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function event(type, data) {
    if (disposed) return false;
    // Record every point, even if the finger has lifted before the next paint.
    if (type === "wipe") {
      updatePointer({pointer:data,w:bufW,h:bufH});
      return true;
    }
    if (type === "clear") {
      if (mctx) {
        mctx.setTransform(1, 0, 0, 1, 0, 0);
        mctx.globalCompositeOperation = "source-over";
        mctx.globalAlpha = 1;
        mctx.fillStyle = "#fff";
        mctx.fillRect(0, 0, mw, mh);
      }
      wipedDirty = false;
      decayAcc = 0;
      prevDown = false;
      hasLast = false;
      return true;
    }
    return false;
  }

  function dispose() {
    disposed = true;
    const kill = c => { if (c) { try { c.width = 0; c.height = 0; } catch {} } };
    kill(mask); kill(alt); kill(comb); kill(plate); kill(plateBg); kill(carSprite);
    mask = mctx = null; alt = actx = null; comb = cctx = null;
    plate = pctx = plateBg = carSprite = plateVeil = null;
    coolWash = vignette = topHaze = null;
    bufKey = ""; wipedDirty = false; prevDown = false; hasLast = false;
    dewDrops = []; lastEmpty = lastLane = null; frozenT = null;
  }

  return { draw, dispose, event };
}
