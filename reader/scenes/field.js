// Chapter 1 — 麦田里的糖 · 深度空间与麦浪
// Pure canvas-2D scene module. No listeners, timers, image loading or DOM outside offscreen caches.
// All overlay geometry lives in the 1672x941 photo coordinate space and is mapped through `rect`
// so the base photograph is always drawn verbatim and every layer tracks camera moves exactly.

const IW = 1672;
const IH = 941;
const TAU = Math.PI * 2;
const HORIZON = 520;

// ---------------------------------------------------------------------------
// small math helpers
// ---------------------------------------------------------------------------
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function smooth01(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// ---------------------------------------------------------------------------
// field geometry (photo pixels). Path is excluded from all field overlays.
// ---------------------------------------------------------------------------
const LEFT_LIMIT = [
  [590, 824], [610, 830], [630, 836], [650, 844], [675, 860], [700, 886],
  [725, 914], [750, 942], [775, 958], [800, 967], [825, 967], [850, 956],
  [875, 945], [900, 932], [920, 925], [950, 910]
];
const RIGHT_LIMIT = [
  [590, 1004], [610, 996], [630, 992], [650, 996], [675, 1008], [700, 1026],
  [725, 1050], [750, 1078], [775, 1092], [800, 1102], [825, 1110], [850, 1120],
  [875, 1132], [900, 1140], [925, 1148], [950, 1152]
];
const LEFT_TOP = [
  [-60, 616], [120, 606], [300, 599], [480, 598], [640, 600], [760, 608], [840, 622], [880, 638]
];
const RIGHT_TOP = [
  [980, 612], [1060, 586], [1140, 556], [1220, 537], [1340, 525], [1500, 521], [1710, 520]
];

function polyX(pts, y) {
  const n = pts.length;
  if (y <= pts[0][0]) return pts[0][1];
  if (y >= pts[n - 1][0]) return pts[n - 1][1];
  for (let i = 1; i < n; i++) {
    if (y <= pts[i][0]) {
      const a = pts[i - 1], b = pts[i];
      return a[1] + (b[1] - a[1]) * ((y - a[0]) / (b[0] - a[0]));
    }
  }
  return pts[n - 1][1];
}
function polyY(pts, x) {
  const n = pts.length;
  if (x <= pts[0][0]) return pts[0][1];
  if (x >= pts[n - 1][0]) return pts[n - 1][1];
  for (let i = 1; i < n; i++) {
    if (x <= pts[i][0]) {
      const a = pts[i - 1], b = pts[i];
      return a[1] + (b[1] - a[1]) * ((x - a[0]) / (b[0] - a[0]));
    }
  }
  return pts[n - 1][1];
}
function leftLimit(y) { return polyX(LEFT_LIMIT, y); }
function rightLimit(y) { return polyX(RIGHT_LIMIT, y); }
function leftTop(x) { return polyY(LEFT_TOP, x); }
function rightTop(x) { return polyY(RIGHT_TOP, x); }
function inLeftField(x, y, m) {
  return y > leftTop(x) + m && x < leftLimit(y) - m;
}
function inRightField(x, y, m) {
  return y > rightTop(x) + m && x > rightLimit(y) + m;
}
function makeFieldClip() {
  const p = new Path2D();
  // left wheat field
  p.moveTo(-40, 616);
  p.bezierCurveTo(120, 606, 300, 596, 470, 598);
  p.bezierCurveTo(620, 598, 740, 604, 815, 620);
  p.lineTo(834, 632);
  for (let y = 632; y <= 952; y += 12) p.lineTo(leftLimit(y), y);
  p.lineTo(-40, 952);
  p.closePath();
  // right wheat field
  p.moveTo(IW + 40, 520);
  p.lineTo(1350, 520);
  p.bezierCurveTo(1270, 522, 1210, 532, 1150, 552);
  p.bezierCurveTo(1090, 566, 1040, 586, 1008, 610);
  p.lineTo(996, 614);
  for (let y = 618; y <= 952; y += 12) p.lineTo(rightLimit(y), y);
  p.lineTo(IW + 40, 952);
  p.closePath();
  return p;
}

// ---------------------------------------------------------------------------
// colour palettes tuned against field.webp (dusk amber, never lemon yellow)
// ---------------------------------------------------------------------------
const PALETTES = {
  warm: {
    deep: '#4d3018', shade: '#6c4823', mid: '#93612f', lit: '#bf884b', rim: '#e8ba7c',
    spark: '#ffdfa8', stem: '#4b3119', leaf: '#6b5229',
    awns: ['#ab7b47', '#d7aa70', '#f0cb94']
  },
  deep: {
    deep: '#3a2412', shade: '#52361d', mid: '#744b26', lit: '#956536', rim: '#bd9059',
    spark: '#e4b781', stem: '#3f2915', leaf: '#574424',
    awns: ['#87603a', '#b38957', '#d3aa76']
  },
  olive: {
    deep: '#3c321b', shade: '#574625', mid: '#7c6131', lit: '#a78248', rim: '#d2ab6d',
    spark: '#efcb93', stem: '#47351c', leaf: '#635127',
    awns: ['#967a49', '#c29d62', '#dfbd83']
  }
};
const PAL_ORDER = ['warm', 'deep', 'olive'];

// ---------------------------------------------------------------------------
// wind model: travelling crests down-right across the field, gusts larger than crests
// ---------------------------------------------------------------------------
const WS = { phase: 0, crest: 0, trough: 0, light: 0, shade: 0, lean: 0, gust: 0 };
function windAt(x, y, t) {
  const u = clamp((y - HORIZON) / (IH - HORIZON), 0, 1);
  const wl = 122 + 186 * u;
  const warp = 20 * Math.sin((y - 520) * 0.02 + x * 0.003 + t * 0.27)
    + 11 * Math.sin(x * 0.0115 - y * 0.008 + 0.8 - t * 0.19);
  const along = (x - 900) + 0.4 * (y - 520) + warp;
  const ph = (along / wl) * TAU - t * 2.1;
  const s = Math.sin(ph);
  const crest = smooth01(-0.08, 0.92, s);
  const trough = smooth01(-0.08, 0.92, -s);
  const s2 = Math.sin(ph * 0.44 + 1.1 + 0.55 * Math.sin(x * 0.0043 + y * 0.0031 - t * 0.17));
  const slow = 0.5 + 0.5 * Math.sin(ph * 0.33 + s2 * 0.7 + 0.5);
  WS.phase = ph;
  WS.crest = crest;
  WS.trough = trough;
  WS.gust = slow;
  WS.light = crest * (0.66 + 0.34 * (0.5 + 0.5 * s2));
  WS.shade = trough * (0.62 + 0.38 * (0.5 - 0.5 * s2));
  WS.lean = clamp(0.17 + 0.34 * slow + 0.34 * crest + 0.10 * (0.5 + 0.5 * s2), 0, 1);
  return WS;
}

function trailLightAt(x, y, trail) {
  let sum = 0;
  for (let i = 0; i < trail.length; i++) {
    const tr = trail[i];
    const dx = x - tr.x, dy = (y - tr.y) * 1.15;
    const d2 = dx * dx + dy * dy;
    if (d2 < tr.r2) {
      const q = 1 - d2 / tr.r2;
      sum += q * q * (1 - tr.age / tr.life) * tr.power;
    }
  }
  return sum > 1 ? 1 : sum;
}

// ---------------------------------------------------------------------------
// sprite cache builders
// ---------------------------------------------------------------------------
function addGrain(c, amp, seed) {
  const g = c.getContext('2d');
  const w = c.width, h = c.height;
  const im = g.getImageData(0, 0, w, h);
  const d = im.data;
  let s = seed | 0;
  for (let i = 0; i < d.length; i += 4) {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    const r1 = (s >>> 8) & 1023;
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    const r2 = (s >>> 8) & 1023;
    const a = d[i + 3];
    if (a === 0) continue;
    const n = ((r1 / 1023) - 0.5) * amp + ((r2 / 1023) - 0.5) * amp * 0.4;
    d[i] = clamp(d[i] + n * 1.04, 0, 255);
    d[i + 1] = clamp(d[i + 1] + n * 0.86, 0, 255);
    d[i + 2] = clamp(d[i + 2] + n * 0.64, 0, 255);
  }
  g.putImageData(im, 0, 0);
}
function softCopy(c, blurPx) {
  const c2 = makeCanvas(c.width, c.height);
  const g = c2.getContext('2d');
  if ('filter' in g) {
    g.filter = 'blur(' + blurPx + 'px)';
    g.drawImage(c, 0, 0);
    g.filter = 'none';
  } else {
    g.drawImage(c, 0, 0);
  }
  return c2;
}

const EAR_SHAPES = [
  { L: 95, droop: 9, bend: 3, gs: 1.0, n: 13, spread: 0.58 },
  { L: 92, droop: 21, bend: 5, gs: 1.02, n: 13, spread: 0.62 },
  { L: 84, droop: 14, bend: 2, gs: 1.15, n: 12, spread: 0.60 }
];
const EAR_W = 204, EAR_H = 238, EAR_AX = 100, EAR_AY = 210, EAR_SS = 2.2;

function makeEarSprite(shapeId, pal, seed) {
  const rng = mulberry32(seed);
  const c = makeCanvas(Math.ceil(EAR_W * EAR_SS), Math.ceil(EAR_H * EAR_SS));
  const g = c.getContext('2d');
  g.scale(EAR_SS, EAR_SS);
  g.translate(EAR_AX, EAR_AY);
  const sh = EAR_SHAPES[shapeId];
  const L = sh.L, droop = sh.droop, bend = sh.bend;
  const spine = (s) => ({
    x: droop * Math.pow(s, 1.55) + bend * Math.sin(s * Math.PI),
    y: -L * s
  });
  const spineTan = (s) => {
    const dx = droop * 1.55 * Math.pow(Math.max(s, 0.0001), 0.55) + bend * Math.PI * Math.cos(s * Math.PI);
    return Math.atan2(dx, L);
  };

  // neck stub so the sprite merges into the procedural stem
  g.lineCap = 'round';
  g.strokeStyle = pal.stem;
  g.globalAlpha = 0.9;
  g.lineWidth = 2.6;
  g.beginPath(); g.moveTo(0, 24); g.lineTo(0, 2); g.stroke();

  const grains = [];
  const backAwns = [];
  const frontAwns = [];
  const nodes = sh.n;
  for (let k = 0; k < nodes; k++) {
    const s = 0.055 + 0.885 * (k / (nodes - 1)) + (rng() - 0.5) * 0.012;
    const P = spine(s);
    const tanA = spineTan(s);
    for (let si = 0; si < 2; si++) {
      const side = si === 0 ? -1 : 1;
      const spread = side * (sh.spread + (rng() - 0.5) * 0.13 + (side > 0 ? -0.03 : 0.02));
      const dirA = tanA + spread;
      const bulge = 0.84 + 0.26 * Math.sin(Math.PI * clamp(s + 0.06, 0, 1));
      const len = (13.6 + rng() * 3.0) * sh.gs * bulge * (side > 0 ? 1.04 : 0.95);
      const wdt = (6.5 + rng() * 1.3) * sh.gs * (side > 0 ? 1.04 : 0.94);
      const px = Math.cos(tanA), py = Math.sin(tanA);
      const gx = P.x + px * side * 1.4, gy = P.y + py * side * 1.4;
      const grain = { x: gx, y: gy, ang: dirA, len, w: wdt, s, side };
      grains.push(grain);
      // awns radiating from the grain tip
      const tipX = gx + Math.sin(dirA) * len, tipY = gy - Math.cos(dirA) * len;
      const topBoost = 0.68 + 0.42 * s;
      const na = rng() < 0.55 ? 2 : 1;
      for (let a = 0; a < na; a++) {
        const out = side * (0.05 + rng() * 0.22 + a * 0.17);
        const ang = dirA + out + (rng() - 0.5) * 0.10;
        const alen = (23 + rng() * 24 + a * 9) * topBoost * (0.86 + 0.2 * rng());
        const curve = side * (2 + rng() * 7) + (rng() - 0.5) * 4;
        const awn = {
          x: tipX - Math.sin(dirA) * len * 0.14, y: tipY + Math.cos(dirA) * len * 0.14,
          ang, len: alen, curve, lw: 0.55 + rng() * 0.32,
          alpha: 0.42 + rng() * 0.36, tone: rng() < 0.5 ? 0 : (rng() < 0.72 ? 1 : 2)
        };
        if (side < 0 || rng() < 0.3) backAwns.push(awn); else frontAwns.push(awn);
      }
    }
  }
  // terminal spikelets
  const endP = spine(1);
  const endTan = spineTan(1);
  for (let t = 0; t < 2; t++) {
    const da = endTan + (t === 0 ? 0.02 : (rng() - 0.5) * 0.3);
    const len = (12.5 + rng() * 2.2) * sh.gs;
    const wdt = (5.6 + rng() * 1.1) * sh.gs;
    const gx = endP.x + (t === 0 ? 0 : (t === 1 ? -2.0 : 2.0));
    const gy = endP.y + 3 + t * 3;
    grains.push({ x: gx, y: gy, ang: da, len, w: wdt, s: 1.02, side: t === 0 ? 1 : -1 });
    for (let a = 0; a < 2; a++) {
      const ang = da + (a === 0 ? -0.08 : 0.14) + (rng() - 0.5) * 0.12;
      const alen = 42 + rng() * 24;
      frontAwns.push({
        x: gx + Math.sin(da) * len * 0.85, y: gy - Math.cos(da) * len * 0.85,
        ang, len: alen, curve: (rng() - 0.5) * 9, lw: 0.62 + rng() * 0.3,
        alpha: 0.6 + rng() * 0.28, tone: rng() < 0.6 ? 1 : 2
      });
    }
  }

  function drawAwn(a) {
    const dx = Math.sin(a.ang), dy = -Math.cos(a.ang);
    const nx = Math.cos(a.ang), ny = Math.sin(a.ang);
    const ex = a.x + dx * a.len + nx * a.curve;
    const ey = a.y + dy * a.len + ny * a.curve;
    const cx = a.x + dx * a.len * 0.56 + nx * a.curve * 0.42;
    const cy = a.y + dy * a.len * 0.56 + ny * a.curve * 0.42;
    g.strokeStyle = pal.awns[a.tone];
    g.globalAlpha = a.alpha;
    g.lineWidth = a.lw;
    g.beginPath(); g.moveTo(a.x, a.y); g.quadraticCurveTo(cx, cy, ex, ey); g.stroke();
  }

  // back awns
  for (let i = 0; i < backAwns.length; i++) drawAwn(backAwns[i]);

  // soft interior occlusion under the head
  g.save();
  g.globalAlpha = 0.24;
  g.fillStyle = pal.deep;
  g.beginPath();
  g.ellipse(droop * 0.42, -L * 0.5, 8.5 * sh.gs, L * 0.42, 0.18, 0, TAU);
  g.fill();
  g.restore();

  // grains from base to tip
  grains.sort((a, b) => a.s - b.s);
  for (let i = 0; i < grains.length; i++) {
    const gr = grains[i];
    g.save();
    g.translate(gr.x, gr.y);
    g.rotate(gr.ang);
    const w = gr.w, l = gr.len;
    g.beginPath();
    g.moveTo(0, 1.6);
    g.bezierCurveTo(-w * 0.52, -l * 0.20, -w * 0.46, -l * 0.74, 0, -l);
    g.bezierCurveTo(w * 0.46, -l * 0.74, w * 0.52, -l * 0.20, 0, 1.6);
    g.closePath();
    const grd = g.createLinearGradient(-w * 0.55, 0, w * 0.55, 0);
    grd.addColorStop(0, pal.deep);
    grd.addColorStop(0.24, pal.shade);
    grd.addColorStop(0.58, pal.mid);
    grd.addColorStop(0.87, pal.lit);
    grd.addColorStop(1, pal.rim);
    g.globalAlpha = 0.97;
    g.fillStyle = grd;
    g.fill();
    // inner crease and lit rim
    g.lineCap = 'round';
    g.globalAlpha = 0.38;
    g.strokeStyle = pal.deep;
    g.lineWidth = 0.7;
    g.beginPath(); g.moveTo(-w * 0.12, -l * 0.12); g.quadraticCurveTo(-w * 0.16, -l * 0.5, -w * 0.04, -l * 0.82); g.stroke();
    g.globalAlpha = 0.58;
    g.strokeStyle = pal.rim;
    g.lineWidth = 0.62;
    g.beginPath(); g.moveTo(w * 0.34, -l * 0.16); g.quadraticCurveTo(w * 0.34, -l * 0.5, w * 0.09, -l * 0.86); g.stroke();
    // glume whisker
    g.globalAlpha = 0.5;
    g.lineWidth = 0.6;
    g.beginPath(); g.moveTo(gr.side * w * 0.48, -l * 0.5); g.lineTo(gr.side * (w * 0.5 + 2.6), -l * 0.95); g.stroke();
    g.restore();
  }

  // front awns (sun-catching, slightly stronger)
  for (let i = 0; i < frontAwns.length; i++) drawAwn(frontAwns[i]);

  // subtle warm bloom on the sun-facing edge of the whole ear
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = 0.10;
  const lg = g.createLinearGradient(-12, -L * 0.4, 26, -L * 0.55);
  lg.addColorStop(0, 'rgba(255,190,110,0)');
  lg.addColorStop(1, 'rgba(255,206,138,0.8)');
  g.fillStyle = lg;
  g.beginPath(); g.ellipse(8, -L * 0.5, 16, L * 0.46, 0.24, 0, TAU); g.fill();
  g.restore();

  addGrain(c, 17, seed * 7 + 3);
  return softCopy(c, 0.55);
}

function makeLeafSprite(variant, pal, seed) {
  const rng = mulberry32(seed);
  const SS = 2.0;
  const W = 96, H = 194, AX = 48, AY = 184;
  const c = makeCanvas(Math.ceil(W * SS), Math.ceil(H * SS));
  const g = c.getContext('2d');
  g.scale(SS, SS);
  g.translate(AX, AY);
  const len = 148 + variant * 6 + rng() * 10;
  const maxW = 4.6 + rng() * 1.5;
  const bend = (variant % 2 === 0 ? 1 : -1) * (14 + rng() * 10);
  const twist = (rng() - 0.5) * 9;
  const N = 16;
  const ptsL = [], ptsR = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const cx = bend * Math.pow(u, 1.65) + twist * Math.sin(u * Math.PI);
    const cy = -len * u + Math.abs(bend) * 0.10 * u * u;
    const dx = bend * 1.65 * Math.pow(Math.max(u, 0.0001), 0.65) + twist * Math.PI * Math.cos(u * Math.PI);
    const dy = -len + Math.abs(bend) * 0.2 * u;
    const dl = Math.hypot(dx, dy);
    const nx = -dy / dl, ny = dx / dl;
    const w = maxW * Math.pow(Math.sin(Math.PI * Math.pow(clamp(u, 0.001, 0.999), 0.7)), 0.8) * (0.9 + 0.1 * rng());
    ptsL.push([cx + nx * w, cy + ny * w]);
    ptsR.push([cx - nx * w, cy - ny * w]);
  }
  g.beginPath();
  g.moveTo(ptsR[0][0], ptsR[0][1]);
  for (let i = 1; i <= N; i++) g.lineTo(ptsR[i][0], ptsR[i][1]);
  for (let i = N; i >= 0; i--) g.lineTo(ptsL[i][0], ptsL[i][1]);
  g.closePath();
  const lg = g.createLinearGradient(0, 8, bend * 0.8, -len);
  lg.addColorStop(0, pal.deep);
  lg.addColorStop(0.28, pal.shade);
  lg.addColorStop(0.66, pal.leaf);
  lg.addColorStop(1, pal.lit);
  g.fillStyle = lg;
  g.globalAlpha = 0.94;
  g.fill();
  // lit edge
  g.lineCap = 'round';
  g.strokeStyle = pal.rim;
  g.globalAlpha = 0.5;
  g.lineWidth = 0.75;
  g.beginPath();
  for (let i = 1; i < N; i++) { if (i === 1) g.moveTo(ptsL[i][0] + 0.6, ptsL[i][1]); else g.lineTo(ptsL[i][0] + 0.6, ptsL[i][1]); }
  g.stroke();
  // central vein
  g.strokeStyle = pal.deep;
  g.globalAlpha = 0.42;
  g.lineWidth = 0.85;
  g.beginPath();
  for (let i = 1; i < N; i++) {
    const u = i / N;
    const cx = bend * Math.pow(u, 1.65) + twist * Math.sin(u * Math.PI);
    const cy = -len * u + Math.abs(bend) * 0.10 * u * u;
    if (i === 1) g.moveTo(cx, cy); else g.lineTo(cx, cy);
  }
  g.stroke();
  addGrain(c, 15, seed * 13 + 5);
  return softCopy(c, 0.6);
}

function makeWaveTexture(light, variant, seed) {
  const W = 320, H = 96;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const rng = mulberry32(seed);
  // soft feathered body
  g.save();
  g.translate(W / 2, H / 2 + (rng() - 0.5) * 4);
  g.scale(1, 0.26);
  const rg = g.createRadialGradient(0, 0, 6, 0, 0, W * 0.52);
  if (light) {
    rg.addColorStop(0, 'rgba(255,212,144,0.16)');
    rg.addColorStop(0.55, 'rgba(255,196,122,0.07)');
    rg.addColorStop(1, 'rgba(255,190,110,0)');
  } else {
    rg.addColorStop(0, 'rgba(26,14,7,0.24)');
    rg.addColorStop(0.55, 'rgba(38,21,10,0.11)');
    rg.addColorStop(1, 'rgba(40,24,12,0)');
  }
  g.fillStyle = rg;
  g.beginPath(); g.arc(0, 0, W * 0.52, 0, TAU); g.fill();
  g.restore();
  // fibrous glint / shadow streaks
  g.lineCap = 'round';
  const count = 100;
  for (let i = 0; i < count; i++) {
    const u = (i + rng() * 0.9) / count;
    const env = Math.pow(Math.sin(Math.PI * clamp(u, 0.001, 0.999)), 1.15);
    const px = 14 + u * (W - 28) + (rng() - 0.5) * 10;
    const cy0 = H / 2 + 8 * Math.sin(u * TAU * 1.2 + variant * 2.1) + 5 * Math.sin(u * TAU * 2.6 + variant * 0.9);
    const gauss = (rng() + rng() + rng() - 1.5) / 1.5;
    const py = cy0 + gauss * 13;
    const len = 9 + rng() * 22;
    const ang = -(0.62 + (rng() - 0.5) * 0.44);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const x0 = px - ca * len * 0.5, y0 = py - sa * len * 0.5;
    const x1 = px + ca * len * 0.5, y1 = py + sa * len * 0.5;
    const curve = (rng() - 0.5) * len * 0.55;
    const cx = px - sa * curve, cy = py + ca * curve;
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1);
    if (light) {
      const tc = rng();
      const col = tc < 0.5 ? '255,214,154' : (tc < 0.82 ? '255,229,184' : '242,180,116');
      const alpha = (0.20 + rng() * 0.42) * env * (0.65 + 0.35 * Math.min(1, Math.abs(px - W / 2) / 80 + 0.45));
      g.strokeStyle = 'rgba(' + col + ',' + alpha.toFixed(3) + ')';
      g.lineWidth = 0.7 + rng() * 1.1;
    } else {
      const col = rng() < 0.6 ? '26,14,7' : '44,25,12';
      const alpha = (0.18 + rng() * 0.32) * env;
      g.strokeStyle = 'rgba(' + col + ',' + alpha.toFixed(3) + ')';
      g.lineWidth = 1.0 + rng() * 1.7;
    }
    g.stroke();
  }
  return c;
}

function makeSoftDot(inner, mid) {
  const S = 48;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  rg.addColorStop(0, inner);
  rg.addColorStop(0.32, mid);
  rg.addColorStop(1, 'rgba(255,220,170,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, S, S);
  return c;
}

function makeSmokePuff(seed) {
  const S = 96;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rng = mulberry32(seed);
  for (let i = 0; i < 7; i++) {
    const x = S / 2 + (rng() - 0.5) * 34;
    const y = S / 2 + (rng() - 0.5) * 26;
    const r = 18 + rng() * 20;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(196,171,156,0.30)');
    rg.addColorStop(0.5, 'rgba(186,160,144,0.15)');
    rg.addColorStop(1, 'rgba(180,150,134,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  addGrain(c, 14, seed * 11 + 9);
  return softCopy(c, 2.2);
}

function makeGlowSprite() {
  const S = 192;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  rg.addColorStop(0, 'rgba(255,224,166,0.55)');
  rg.addColorStop(0.22, 'rgba(255,196,126,0.26)');
  rg.addColorStop(0.55, 'rgba(255,178,108,0.08)');
  rg.addColorStop(1, 'rgba(255,170,100,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, S, S);
  return c;
}

// ---------------------------------------------------------------------------
// cached scene state
// ---------------------------------------------------------------------------
function buildCache() {
  const C = {
    clip: makeFieldClip(),
    ears: [], earMeta: [], leaves: [], waveLight: [], waveDark: [],
    anchors: [], flecks: [], stalks: [],
    dust: [], insects: [], trail: [],
    ptr: { has: false, x: 0, y: 0, vx: 0, vy: 0, down: false, acc: 0 },
    dot: makeSoftDot('rgba(255,240,208,0.95)', 'rgba(255,216,154,0.38)'),
    smoke: [makeSmokePuff(41), makeSmokePuff(87)],
    glow: makeGlowSprite(),
    dustTint: makeSoftDot('rgba(188,143,100,0.95)', 'rgba(150,104,68,0.35)')
  };
  const rng = mulberry32(0x51a7f3e1);

  // ear sprites: 3 shapes x 3 palettes
  for (let p = 0; p < 3; p++) {
    for (let s = 0; s < 3; s++) {
      C.ears.push(makeEarSprite(s, PALETTES[PAL_ORDER[p]], 100 + p * 31 + s * 7));
    }
  }
  for (let s = 0; s < 3; s++) C.earMeta.push({ tipX: EAR_SHAPES[s].droop, L: EAR_SHAPES[s].L });

  // leaf sprites: 2 bends x 2 palettes
  C.leaves.push(makeLeafSprite(0, PALETTES.warm, 301));
  C.leaves.push(makeLeafSprite(1, PALETTES.olive, 302));
  C.leaves.push(makeLeafSprite(2, PALETTES.warm, 303));
  C.leaves.push(makeLeafSprite(3, PALETTES.deep, 304));

  for (let v = 0; v < 3; v++) {
    C.waveLight.push(makeWaveTexture(true, v, 501 + v));
    C.waveDark.push(makeWaveTexture(false, v, 521 + v));
  }

  // --- wave ribbon anchors (grid with jitter; phase at anchor drives brightness) ---
  const lxs = [45, 150, 255, 360, 465, 570, 675, 780, 875];
  const lys = [630, 680, 735, 795, 855, 915];
  for (let r = 0; r < lys.length; r++) {
    for (let cI = 0; cI < lxs.length; cI++) {
      const x = lxs[cI] + (rng() - 0.5) * 40;
      const y = lys[r] + (rng() - 0.5) * 16;
      if (!inLeftField(x, y, 24)) continue;
      const sc = 0.60 + 0.55 * clamp((y - 600) / 340, 0, 1);
      C.anchors.push({
        x, y, sc: sc * (0.92 + rng() * 0.18), rot: -0.30 + (rng() - 0.5) * 0.08,
        v: (r + cI) % 3, bias: 1.0, jit: rng() * TAU, low: ((r + cI) % 2 === 0)
      });
    }
  }
  const rxs = [1070, 1170, 1270, 1370, 1470, 1570, 1660];
  const rys = [560, 600, 648, 704, 770, 848, 920];
  for (let r = 0; r < rys.length; r++) {
    for (let cI = 0; cI < rxs.length; cI++) {
      const x = rxs[cI] + (rng() - 0.5) * 36;
      const y = rys[r] + (rng() - 0.5) * 14;
      if (!inRightField(x, y, 28)) continue;
      if (y < 640 && x < 1140) continue;
      const sc = 0.50 + 0.58 * clamp((y - 520) / 400, 0, 1);
      C.anchors.push({
        x, y, sc: sc * (0.92 + rng() * 0.18), rot: -0.28 + (rng() - 0.5) * 0.08,
        v: (r + cI + 1) % 3, bias: x < 1210 ? 0.94 : 0.86, jit: rng() * TAU, low: ((r + cI) % 2 === 0)
      });
    }
  }

  // --- light flecks riding the wave (fibrous, never round sparkles) ---
  let guard = 0;
  while (C.flecks.length < 170 && guard++ < 2500) {
    const left = rng() < 0.54;
    let x, y;
    if (left) {
      y = 606 + 332 * Math.pow(rng(), 0.86);
      x = rng() * 960;
      if (!inLeftField(x, y, 20)) continue;
    } else {
      y = 536 + 402 * Math.pow(rng(), 0.9);
      x = 1010 + rng() * 660;
      if (!inRightField(x, y, 22)) continue;
      if (y < 600 && x < 1160) continue;
    }
    const u = clamp((y - 530) / 410, 0, 1);
    const sc = 0.62 + 0.62 * u;
    C.flecks.push({
      x, y,
      len: (2.4 + rng() * 4.6) * sc,
      ang: -0.92 + (rng() - 0.5) * 0.5,
      bend: (rng() - 0.5) * 3.4 * sc,
      lw: (0.75 + rng() * 0.75) * sc,
      alpha: 0.34 + rng() * 0.3,
      bias: left ? 1.0 : 0.84,
      fork: rng() < 0.42
    });
  }

  // --- hero wheat layout ---
  // [cx, cy, count, hintScale, deepBias(0 left / 1 right), priority, leaf palettes 0warm 1olive 2deep]
  const CLUSTERS = [
    // left field — mid
    [170, 770, 2, 0.74, 0, 1], [505, 768, 2, 0.74, 0, 1], [770, 786, 2, 0.78, 0, 1], [880, 802, 2, 0.80, 0, 1],
    [82, 838, 3, 0.90, 0, 1], [325, 832, 3, 0.90, 0, 1], [565, 822, 3, 0.88, 0, 1], [740, 852, 3, 0.93, 0, 0],
    // left field — near
    [878, 850, 3, 0.95, 0, 0], [75, 948, 3, 1.04, 0, 0], [258, 930, 3, 1.00, 0, 0],
    [470, 954, 3, 1.06, 0, 0], [650, 924, 3, 1.00, 0, 0], [806, 930, 3, 1.00, 0, 0],
    // right field — far
    [1235, 664, 2, 0.68, 1, 1], [1420, 656, 2, 0.68, 1, 1], [1590, 670, 2, 0.68, 1, 1],
    // right field — mid
    [1175, 705, 2, 0.78, 1, 1], [1330, 700, 2, 0.78, 1, 1], [1492, 700, 2, 0.78, 1, 1], [1630, 728, 2, 0.82, 1, 1],
    [1222, 798, 3, 0.92, 1, 0], [1388, 815, 3, 0.94, 1, 1], [1536, 800, 3, 0.93, 1, 1], [1648, 820, 2, 0.94, 1, 1],
    // right field — near
    [1242, 910, 3, 1.00, 1, 0], [1372, 902, 3, 1.00, 1, 0], [1512, 886, 3, 1.00, 1, 0],
    [1642, 938, 3, 1.04, 1, 0], [1180, 864, 3, 0.98, 1, 0]
  ];
  const LEAF_PICK = [[0, 1, 0, 2], [2, 1, 2, 0], [1, 0, 2, 1]];
  let seed = 9001;
  for (let ci = 0; ci < CLUSTERS.length; ci++) {
    const def = CLUSTERS[ci];
    const isRight = def[4] === 1;
    const prio = def[5];
    let cx = def[0], cy = def[1];
    // perspective scale grows toward camera
    const dScale = 0.58 + 0.62 * clamp((cy - 600) / 350, 0, 1.05);
    const stemBase = 65 + 50 * clamp((cy - 600) / 340, 0, 1.1);
    const count = def[2];
    const hint = def[3];
    for (let k = 0; k < count; k++) {
      const r = mulberry32(seed++);
      let rx = cx + (k - (count - 1) / 2) * (13 + 5 * r()) * dScale + (r() - 0.5) * 15;
      let ry = cy + (r() - 0.5) * 20 + (k === 0 ? 0 : (r() - 0.5) * 9);
      if (isRight) {
        const lim = rightLimit(clamp(ry, 590, 950)) + 33;
        if (rx < lim) rx = lim + r() * 10;
      } else {
        const lim = leftLimit(clamp(ry, 590, 950)) - 28;
        if (rx > lim) rx = lim - r() * 8;
      }
      // palette selection
      let palIdx;
      if (isRight) palIdx = r() < 0.58 ? 1 : (r() < 0.6 ? 2 : 0);
      else palIdx = r() < 0.56 ? 0 : (r() < 0.64 ? 1 : 2);
      if (prio >= 1 && r() < 0.22) palIdx = 2;
      const shape = Math.floor(r() * 3) % 3;
      const size = dScale * hint * (0.9 + 0.22 * r());
      const stemLen = stemBase * hint * (0.85 + 0.28 * r());
      const leaf = r() < 0.62;
      const lowKeep = (prio === 0 && k < 2) || (prio === 1 && k === 0);
      const stalk = {
        rx, ry, size, stemLen, prio, lowKeep,
        sprite: palIdx * 3 + shape, shape, pal: palIdx,
        baseTilt: 0.00 + r() * 0.20 + (isRight ? 0.02 : 0.03),
        phase: r() * TAU, windBias: 0.90 + r() * 0.18,
        alpha: clamp(0.66 + 0.34 * clamp((ry - 600) / 300, 0, 1), 0.66, 1),
        sx: 0.93 + r() * 0.15, sy: 0.94 + r() * 0.12,
        flip: 1,
        leaf: leaf && (prio === 0 || k === 0 ? leaf : false),
        leafSprite: LEAF_PICK[isRight ? 1 : 0][Math.floor(r() * 4) % 4],
        leafAng: (r() < 0.5 ? -1 : 1) * (0.22 + r() * 0.26) + (isRight ? 0.06 : 0.02),
        leafSize: size * (0.68 + r() * 0.22),
        leafPhase: r() * TAU,
        dyn: prio === 0 && r() < 0.72,
        dynLen: 0.82 + r() * 0.4,
        sa: 0, sv: 0
      };
      // keep low quality leaner: secondary leaves dropped
      if (!lowKeep) stalk.leaf = false;
      C.stalks.push(stalk);
    }
  }
  C.stalks.sort((a, b) => a.ry - b.ry);

  // --- dust motes (few, clustered in the low sun air) ---
  const dustCount = 22;
  for (let i = 0; i < dustCount; i++) {
    const air = i < 14;
    const ax = air ? 930 + rng() * 410 : 980 + rng() * 520;
    const ay = air ? 300 + rng() * 250 : 560 + rng() * 170;
    C.dust.push({
      ax, ay,
      ox: 22 + rng() * 28, oy: 14 + rng() * 20,
      w1: 0.12 + rng() * 0.12, w2: 0.42 + rng() * 0.35, w3: 0.15 + rng() * 0.14, w4: 0.5 + rng() * 0.4,
      p1: rng() * TAU, p2: rng() * TAU, p3: rng() * TAU, p4: rng() * TAU, p5: rng() * TAU,
      size: 2.2 + rng() * 3.6, alpha: 0.20 + rng() * 0.24, warm: air ? 1 : (rng() < 0.6 ? 1 : 0),
      flick: 0.55 + rng() * 0.7
    });
  }

  // --- tiny midges dancing in the warm air ---
  const bugDefs = [
    [1085, 402, 28, 17, 0.92, 2.25, 1.12, 2.9, 0.2],
    [1228, 368, 34, 20, 0.78, 2.05, 1.28, 2.6, 1.6],
    [1192, 468, 26, 15, 1.02, 2.42, 1.04, 3.2, 2.7],
    [1004, 462, 30, 18, 0.86, 1.95, 1.32, 3.4, 3.9],
    [1310, 502, 24, 14, 1.08, 2.55, 0.96, 2.75, 5.1],
    [948, 568, 30, 16, 0.82, 2.2, 1.16, 2.35, 0.9]
  ];
  for (let i = 0; i < bugDefs.length; i++) {
    const d = bugDefs[i];
    C.insects.push({
      x: d[0], y: d[1], ax: d[2], ay: d[3], w1: d[4], w2: d[5], w3: d[6], w4: d[7], p: d[8],
      bx: d[2] * 0.32, by: d[3] * 0.3, size: 1.15 + (i % 3) * 0.22, wp: rng() * TAU
    });
  }
  return C;
}

// ---------------------------------------------------------------------------
// pointer trail & springs
// ---------------------------------------------------------------------------
function addTrailPoint(C, x, y, vx, vy, down, power) {
  const trail = C.trail;
  if (trail.length > 22) trail.shift();
  trail.push({ x, y, vx, vy, age: 0, life: 0.9, r2: 145 * 145, power, down: down ? 1 : 0 });
}

function updatePointer(C, f, rect, dtSim) {
  const p = f.pointer;
  const ptr = C.ptr;
  const validRect = rect && rect.w > 1 && rect.h > 1;
  const inside = !!p && p.inside !== false && Number.isFinite(p.x) && Number.isFinite(p.y) && validRect;
  if (inside) {
    const px = (p.x - rect.x) * IW / rect.w;
    const py = (p.y - rect.y) * IH / rect.h;
    const down = !!p.down;
    if (ptr.has) {
      const dx = px - ptr.x, dy = py - ptr.y;
      const dist = Math.hypot(dx, dy);
      const invdt = 1 / Math.min(0.05, Math.max(dtSim, 1 / 120));
      const ivx = clamp(dx * invdt, -1500, 1500);
      const ivy = clamp(dy * invdt, -1500, 1500);
      ptr.vx += (ivx - ptr.vx) * 0.55;
      ptr.vy += (ivy - ptr.vy) * 0.55;
      ptr.acc += dtSim;
      if (dist > 1.5) {
        const steps = dist > 26 ? 2 : 1;
        for (let s = 1; s <= steps; s++) {
          const k = s / steps;
          addTrailPoint(C, ptr.x + dx * k, ptr.y + dy * k, ptr.vx, ptr.vy, down, down ? 1.2 : 0.94);
        }
        ptr.acc = 0;
      } else if (down && ptr.acc > 0.06) {
        addTrailPoint(C, px, py, ptr.vx * 0.25, ptr.vy * 0.25, true, 1.05);
        ptr.acc = 0;
      }
    }
    ptr.x = px; ptr.y = py; ptr.has = true; ptr.down = down;
  } else {
    ptr.has = false; ptr.down = false;
    ptr.vx *= 0.6; ptr.vy *= 0.6;
  }
  // age trail regardless (so still frames settle gently without requiring t)
  const trail = C.trail;
  for (let i = trail.length - 1; i >= 0; i--) {
    trail[i].age += dtSim;
    if (trail[i].age >= trail[i].life) trail.splice(i, 1);
  }
}

function updateSprings(C, dtSim) {
  const trail = C.trail;
  const nt = trail.length;
  const stalks = C.stalks;
  const decay = Math.exp(-7.4 * dtSim);
  for (let i = 0; i < stalks.length; i++) {
    const s = stalks[i];
    let target = 0;
    if (nt > 0) {
      const mx = s.rx, my = s.ry - s.stemLen * 0.52;
      for (let j = 0; j < nt; j++) {
        const tr = trail[j];
        const dx = mx - tr.x, dy = my - tr.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < tr.r2) {
          const q = 1 - d2 / tr.r2;
          const wgt = q * q * (1 - tr.age / tr.life) * tr.power;
          target += clamp(tr.vx / 760, -1, 1) * wgt * 0.34;
          if (tr.down) target += (dx >= 0 ? 1 : -1) * wgt * 0.15;
        }
      }
      target = clamp(target, -0.34, 0.34);
    }
    s.sv += (target - s.sa) * 40 * dtSim;
    s.sv *= decay;
    s.sa += s.sv * dtSim;
    if (s.sa > 0.44) { s.sa = 0.44; s.sv = 0; }
    else if (s.sa < -0.44) { s.sa = -0.44; s.sv = 0; }
  }
}

// ---------------------------------------------------------------------------
// drawing layers
// ---------------------------------------------------------------------------
function drawSmoke(ctx, C, t) {
  const N = 9;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < N; i++) {
    const u = ((t * 0.050 + i / N) % 1 + 1) % 1;
    const x = 1549 + 92 * u * (0.5 + 0.5 * u) + 7 * Math.sin(u * 6.5 + i * 1.7 + t * 0.25);
    const y = 414 - 98 * Math.pow(u, 0.88) - 6 * u * u + 4 * Math.sin(u * 5.2 + i * 2.1 + t * 0.12);
    const size = 9 + 44 * u;
    const fadeIn = smooth01(0, 0.14, u);
    const fadeOut = Math.pow(1 - u, 1.25);
    const a = 0.30 * fadeIn * fadeOut * (0.82 + 0.18 * Math.sin(t * 0.45 + i * 1.9));
    if (a < 0.008) continue;
    ctx.globalAlpha = a;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.35 + u * 1.1 + i * 0.7 + t * 0.03);
    ctx.drawImage(C.smoke[i % 2], -size / 2, -size * 0.42, size, size * 0.84);
    ctx.restore();
  }
  ctx.restore();
}

function drawWaveLayer(ctx, C, t, high) {
  const anchors = C.anchors;
  const trail = C.trail;
  ctx.save();
  ctx.clip(C.clip);

  // 1) shadow sweep (deepens troughs, reveals light crests later)
  ctx.globalCompositeOperation = 'multiply';
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    if (!high && !a.low) continue;
    const w = windAt(a.x, a.y, t);
    const sh = w.shade;
    if (sh < 0.035) continue;
    const alpha = Math.min(0.62, sh * 0.34 * a.bias);
    if (alpha < 0.01) continue;
    const wd = 316 * a.sc, ht = 96 * a.sc;
    ctx.globalAlpha = alpha;
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.rot);
    ctx.drawImage(C.waveDark[a.v], -wd / 2, -ht / 2, wd, ht);
    ctx.restore();
  }

  // 2) luminous crests + travelling tip glints
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    if (!high && !a.low) continue;
    const w = windAt(a.x, a.y, t);
    let li = w.light;
    const tl = trail.length ? trailLightAt(a.x, a.y, trail) : 0;
    if (tl > 0) li = Math.min(1.15, li + tl * 0.55);
    if (li < 0.045) continue;
    const alpha = Math.min(0.62, li * 0.40 * a.bias);
    if (alpha < 0.012) continue;
    const wd = 322 * a.sc, ht = 98 * a.sc;
    ctx.globalAlpha = alpha;
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.rot);
    ctx.drawImage(C.waveLight[a.v], -wd / 2, -ht / 2, wd, ht);
    ctx.restore();
  }

  // 3) fine fibrous glints on actual ear/awn tips
  const flecks = C.flecks;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffdca4';
  for (let i = 0; i < flecks.length; i++) {
    if (!high && (i & 1)) continue;
    const fl = flecks[i];
    const w = windAt(fl.x, fl.y, t);
    let li = w.light;
    const tl = trail.length ? trailLightAt(fl.x, fl.y, trail) : 0;
    if (tl > 0) li = Math.min(1.2, li + tl * 0.8);
    if (li < 0.10) continue;
    const alpha = Math.min(0.6, Math.pow(li, 1.25) * fl.alpha * fl.bias);
    if (alpha < 0.02) continue;
    const dx = Math.cos(fl.ang) * fl.len, dy = Math.sin(fl.ang) * fl.len;
    const nx = -dy / (fl.len || 1), ny = dx / (fl.len || 1);
    ctx.globalAlpha = alpha;
    ctx.lineWidth = fl.lw;
    ctx.beginPath();
    ctx.moveTo(fl.x - dx, fl.y - dy);
    ctx.quadraticCurveTo(fl.x + nx * fl.bend, fl.y + ny * fl.bend, fl.x + dx, fl.y + dy);
    if (fl.fork) {
      ctx.moveTo(fl.x - dx * 0.35 - ny * 1.2, fl.y - dy * 0.35 + nx * 1.2);
      ctx.lineTo(fl.x + dx * 0.6 + nx * 1.8, fl.y + dy * 0.6 + ny * 1.8);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawStalks(ctx, C, t, high) {
  const stalks = C.stalks;
  const width0 = ctx.canvas ? ctx.canvas.width : 0;
  void width0;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < stalks.length; i++) {
    const s = stalks[i];
    if (!high && !s.lowKeep) continue;
    const pal = PALETTES[PAL_ORDER[s.pal]];
    const w = windAt(s.rx, s.ry, t);
    const size = s.size;
    const stemLen = s.stemLen;
    const lean = w.lean * s.windBias;
    const spring = s.sa;
    const flutter = Math.sin(t * 2.35 + s.phase + w.phase * 1.15);
    const sw = 0.13 + 0.34 * lean + spring + 0.016 * flutter * (0.4 + lean);
    const sinS = Math.sin(sw * 0.72), cosS = Math.cos(sw * 0.72);
    const ex = s.rx + stemLen * sinS + 2.0 * flutter * lean * size;
    const ey = s.ry - stemLen * cosS * (1 - 0.015 * Math.abs(sw));
    const rot = s.baseTilt + sw * 0.86 + 0.032 * Math.sin(t * 2.95 + w.phase * 1.35 + s.phase) + spring * 0.42;

    // leaf behind the stem
    if (s.leaf) {
      const lf = C.leaves[s.leafSprite];
      const la = s.leafAng + lean * 0.20 + spring * 1.5 + 0.04 * Math.sin(t * 2.1 + s.leafPhase + w.phase);
      const ls = s.leafSize;
      ctx.save();
      ctx.translate(s.rx + (s.leafAng > 0 ? 4 : -4) * size, s.ry + 8);
      ctx.rotate(la);
      ctx.globalAlpha = s.alpha * 0.9;
      const lw = 96 * ls, lh = 194 * ls;
      ctx.drawImage(lf, -(lf.width ? 48 / 96 : 0.5) * lw, -(184 / 194) * lh, lw, lh);
      ctx.restore();
    }

    // stem: cubic from root to ear base
    const p0x = s.rx, p0y = s.ry + 5;
    const p1x = s.rx + stemLen * 0.09 * Math.sin(sw * 0.5), p1y = s.ry - stemLen * 0.38;
    const p2x = ex - stemLen * 0.30 * Math.sin(rot * 0.75), p2y = ey + stemLen * 0.26;
    ctx.globalAlpha = 0.74 * s.alpha;
    ctx.strokeStyle = pal.stem;
    ctx.lineWidth = 2.55 * size;
    ctx.beginPath();
    ctx.moveTo(p0x, p0y);
    ctx.bezierCurveTo(p1x, p1y, p2x, p2y, ex, ey);
    ctx.stroke();
    // warm lit edge on the sun side
    ctx.globalAlpha = s.alpha * (0.20 + 0.34 * lean);
    ctx.strokeStyle = pal.rim;
    ctx.lineWidth = 0.82 * size;
    ctx.beginPath();
    ctx.moveTo(p0x + 0.9 * size, p0y);
    ctx.bezierCurveTo(p1x + 0.9 * size, p1y, p2x + 0.9 * size, p2y, ex + 0.8 * size, ey);
    ctx.stroke();

    // ear + awns sprite
    const spr = C.ears[s.sprite];
    const sxk = size * s.sx, syk = size * s.sy;
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(rot);
    ctx.globalAlpha = s.alpha;
    ctx.drawImage(spr, -EAR_AX * sxk, -EAR_AY * syk, EAR_W * sxk, EAR_H * syk);
    ctx.restore();

    // two live, bending sunlit awns from the ear tip
    if (high && s.dyn) {
      const meta = C.earMeta[s.shape];
      const cs = Math.cos(rot), sn = Math.sin(rot);
      const tx = ex + (cs * meta.tipX + sn * meta.L) * sxk;
      const ty = ey + (sn * meta.tipX - cs * meta.L) * syk;
      const baseLen = 34 * s.dynLen * size * (meta.L / 92) + 8 * lean * size;
      ctx.strokeStyle = pal.spark;
      ctx.lineWidth = 0.62 * Math.sqrt(size);
      for (let k = 0; k < 2; k++) {
        const toward = k === 0 ? 1 : -1;
        const dir = rot * 0.72 + toward * (0.24 + 0.05 * Math.sin(s.phase + k * 2.1)) + 0.10 * sw;
        const lag = toward * (-0.05 - 0.16 * sw + 0.05 * Math.sin(t * 2.7 + s.phase * 1.6 + k));
        const len = baseLen * (k === 0 ? 1.0 : 0.8);
        const ex2 = tx + Math.sin(dir + lag) * len;
        const ey2 = ty - Math.cos(dir + lag) * len;
        const mx = tx + Math.sin(dir) * len * 0.52;
        const my = ty - Math.cos(dir) * len * 0.52;
        const cx2 = mx + Math.sin(dir + lag * 2.2) * len * 0.16;
        const cy2 = my - Math.cos(dir + lag * 2.2) * len * 0.16;
        ctx.globalAlpha = s.alpha * (0.34 + 0.34 * lean) * (k === 0 ? 1 : 0.8);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(cx2, cy2, ex2, ey2);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawAtmosphere(ctx, C, t, high) {
  const trail = C.trail;

  // dust motes drifting through the low sun
  ctx.save();
  for (let i = 0; i < C.dust.length; i++) {
    if (!high && (i & 1)) continue;
    const d = C.dust[i];
    const x = d.ax + d.ox * Math.sin(t * d.w1 + d.p1) + 2.6 * Math.sin(t * d.w2 + d.p2);
    const y = d.ay + d.oy * Math.sin(t * d.w3 + d.p3) + 1.8 * Math.sin(t * d.w4 + d.p4) - 2.2 * Math.sin(t * d.w1 * 0.5 + d.p1);
    const tw = 0.55 + 0.45 * Math.sin(t * d.flick + d.p5);
    let a = d.alpha * (0.45 + 0.4 * tw);
    if (trail.length) a += trailLightAt(x, y, trail) * 0.22;
    if (a < 0.02) continue;
    let dx = 0, dy = 0;
    if (trail.length) {
      for (let j = 0; j < trail.length; j++) {
        const tr = trail[j];
        const ddx = x - tr.x, ddy = y - tr.y;
        const d2 = ddx * ddx + ddy * ddy;
        if (d2 < 70 * 70 && d2 > 1) {
          const q = (1 - d2 / 4900);
          dx += (ddx / Math.sqrt(d2)) * q * 9 + tr.vx * 0.014 * q;
          dy += (ddy / Math.sqrt(d2)) * q * 5 + tr.vy * 0.014 * q;
        }
      }
    }
    const sz = d.size * (0.9 + 0.14 * Math.sin(t * d.w2 * 1.3 + d.p3));
    ctx.globalAlpha = Math.min(0.55, a);
    ctx.drawImage(d.warm ? C.dot : C.dustTint, x + dx - sz / 2, y + dy - sz / 2, sz, sz);
  }
  ctx.restore();

  // a few almost-invisible midges
  ctx.save();
  for (let i = 0; i < C.insects.length; i++) {
    if (!high && i > 2) continue;
    const q = C.insects[i];
    const x = q.x + q.ax * Math.sin(t * q.w1 + q.p) + q.bx * Math.sin(t * q.w2 + q.p * 1.7);
    const y = q.y + q.ay * Math.sin(t * q.w3 + q.p * 0.6) + q.by * Math.sin(t * q.w4 + q.p * 2.3);
    const vx = q.ax * q.w1 * Math.cos(t * q.w1 + q.p) + q.bx * q.w2 * Math.cos(t * q.w2 + q.p * 1.7);
    const vy = q.ay * q.w3 * Math.cos(t * q.w3 + q.p * 0.6) + q.by * q.w4 * Math.cos(t * q.w4 + q.p * 2.3);
    const ang = Math.atan2(vy, vx);
    const beat = 0.55 + 0.45 * Math.sin(t * 34 + q.wp);
    // faint wing blur
    ctx.globalAlpha = 0.22 + 0.12 * beat;
    ctx.fillStyle = '#ffe1b2';
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.beginPath(); ctx.ellipse(-0.4, -q.size * 0.85, q.size * 1.25, q.size * 0.32, -0.55 - 0.25 * beat, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-0.4, q.size * 0.85, q.size * 1.25, q.size * 0.32, 0.55 + 0.25 * beat, 0, TAU); ctx.fill();
    ctx.restore();
    // tiny dark body
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = '#2b1c10';
    ctx.beginPath(); ctx.ellipse(x, y, q.size * 1.15, q.size * 0.62, ang, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// public module API
// ---------------------------------------------------------------------------
export function create() {
  let C = null;
  let disposed = false;

  function ensure() {
    if (!C) C = buildCache();
    return C;
  }

  function draw(f) {
    if (disposed || !f || !f.ctx) return;
    const ctx = f.ctx;
    const w = f.w, h = f.h;
    const rect = f.rect || { x: 0, y: 0, w: w || 0, h: h || 0 };
    const t = Number.isFinite(f.t) ? f.t : 0;
    const progress = Number.isFinite(f.progress) ? clamp(f.progress, 0, 1) : 0;
    const high = f.quality !== 'low';
    const dtRaw = Number.isFinite(f.dt) ? clamp(f.dt, 0, 0.1) : 0;
    const dtSim = clamp(dtRaw > 0 ? dtRaw : 1 / 60, 1 / 240, 0.05);

    if (!(rect.w > 1) || !(rect.h > 1)) return;

    const S = ensure();
    if (!f.still) {
      updatePointer(S, f, rect, dtSim);
      updateSprings(S, dtSim);
    }

    // 2) overlays in photo coordinate space mapped by rect
    ctx.save();
    ctx.translate(rect.x, rect.y);
    ctx.scale(rect.w / IW, rect.h / IH);

    // very gentle sun bloom (tracks the sun at 1230,293)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.24 + 0.04 * Math.sin(t * 0.42) + 0.035 * progress;
    const gs = 330 + 14 * Math.sin(t * 0.31);
    ctx.drawImage(S.glow, 1230 - gs / 2, 293 - gs / 2, gs, gs);
    ctx.restore();

    // chimney smoke
    drawSmoke(ctx, S, t);

    // wheat-sea light and shadow, clipped away from path/buildings
    drawWaveLayer(ctx, S, t, high);

    // foreground procedural wheat (back to front)
    drawStalks(ctx, S, t, high);

    // dust and midges
    drawAtmosphere(ctx, S, t, high);

    ctx.restore();
  }

  function dispose() {
    disposed = true;
    if (C) {
      // release offscreen canvases and references
      const lists = [C.ears, C.leaves, C.waveLight, C.waveDark, C.smoke];
      for (const arr of lists) {
        if (arr) {
          for (const c of arr) { if (c && c.width) { c.width = 0; c.height = 0; } }
          arr.length = 0;
        }
      }
      if (C.dot) { C.dot.width = 0; C.dot.height = 0; }
      if (C.dustTint) { C.dustTint.width = 0; C.dustTint.height = 0; }
      if (C.glow) { C.glow.width = 0; C.glow.height = 0; }
      C.stalks.length = 0;
      C.anchors.length = 0;
      C.flecks.length = 0;
      C.dust.length = 0;
      C.insects.length = 0;
      C.trail.length = 0;
      C = null;
    }
  }

  return { draw, dispose };
}
