// Chapter 3 「面向落日的人」 — lone figure in a long dark trench coat (back view),
// wet-sand reflection and distant seabirds, overlaid on the sunset seascape
// rendered by the shell. Pure Canvas2D, no DOM/UI/listeners/timers.

const TAU = Math.PI * 2;
const PI = Math.PI;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rgba = (c, a) => 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a < 0 ? 0 : a > 1 ? 1 : a).toFixed(3) + ')';
const rgb = (c) => 'rgb(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ')';

function hex(h) {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

// ---------------------------------------------------------------------------
// Lighting / palette keyframes by chapter progress (0 golden, .36 sunset, .68 blue, 1 night)
// ---------------------------------------------------------------------------
const PAL_SPEC = [
  [0.00, {
    c0: '#0a0b10', c1: '#1b1b23', c2: '#3a2e2d', c3: '#96522e',
    tr0: '#0b0c11', tr1: '#1d1d26', tr2: '#3e3030',
    sh0: '#090809', sh1: '#241a16',
    sk0: '#6a4236', sk1: '#a8684c', sk2: '#e09a6a',
    hr0: '#0d0a09', hr1: '#2a1d16', hr2: '#7a4a2c',
    rim1: '#ffc47a', rim2: '#e8823f', rimC: '#6c7fa4', bnc: '#b05e30',
    reflSh: '#1a1110', bird0: '#241a1b', bird1: '#8a5338',
    reflA: 0.68, contactA: 0.60, birdA: 1.00, keyI: 1.00
  }],
  [0.36, {
    c0: '#0a0a10', c1: '#1b1a23', c2: '#3a2b2c', c3: '#96492b',
    tr0: '#0b0b11', tr1: '#1d1c26', tr2: '#3c2c2d',
    sh0: '#090708', sh1: '#241814',
    sk0: '#633c34', sk1: '#a05d46', sk2: '#da8a5c',
    hr0: '#0d0a09', hr1: '#2a1b14', hr2: '#7a4128',
    rim1: '#ffab62', rim2: '#e26a37', rimC: '#5f7098', bnc: '#a8522c',
    reflSh: '#180f10', bird0: '#221719', bird1: '#7e4430',
    reflA: 0.64, contactA: 0.60, birdA: 0.86, keyI: 1.00
  }],
  [0.68, {
    c0: '#070b13', c1: '#121a2a', c2: '#24314a', c3: '#465675',
    tr0: '#080b13', tr1: '#141c2c', tr2: '#28344e',
    sh0: '#06070c', sh1: '#131826',
    sk0: '#2f2c3a', sk1: '#62545f', sk2: '#98818a',
    hr0: '#08090d', hr1: '#181a25', hr2: '#3a3f58',
    rim1: '#a6b6e0', rim2: '#6274ad', rimC: '#2f3c5e', bnc: '#2c3858',
    reflSh: '#070a12', bird0: '#0e1220', bird1: '#374363',
    reflA: 0.50, contactA: 0.55, birdA: 0.42, keyI: 0.80
  }],
  [1.00, {
    c0: '#04060b', c1: '#0a0f1a', c2: '#141d31', c3: '#243254',
    tr0: '#04060b', tr1: '#0b101c', tr2: '#162034',
    sh0: '#030407', sh1: '#0a0d17',
    sk0: '#191b26', sk1: '#343342', sk2: '#5a566c',
    hr0: '#040508', hr1: '#0c0f18', hr2: '#1e263a',
    rim1: '#536a9c', rim2: '#2c3c62', rimC: '#1a2440', bnc: '#1c2540',
    reflSh: '#03050a', bird0: '#05070d', bird1: '#141b2e',
    reflA: 0.34, contactA: 0.50, birdA: 0.00, keyI: 0.58
  }]
];
const COL_KEYS = ['c0', 'c1', 'c2', 'c3', 'tr0', 'tr1', 'tr2', 'sh0', 'sh1', 'sk0', 'sk1', 'sk2',
  'hr0', 'hr1', 'hr2', 'rim1', 'rim2', 'rimC', 'bnc', 'reflSh', 'bird0', 'bird1'];
const NUM_KEYS = ['reflA', 'contactA', 'birdA', 'keyI'];
const STOPS = PAL_SPEC.map(([p, o]) => {
  const s = { p };
  for (const k of COL_KEYS) s[k] = hex(o[k]);
  for (const k of NUM_KEYS) s[k] = o[k];
  return s;
});

function makeLight() {
  const L = {};
  for (const k of COL_KEYS) L[k] = [0, 0, 0];
  for (const k of NUM_KEYS) L[k] = 0;
  return L;
}

function evalLight(L, p) {
  p = clamp(p, 0, 1);
  let a = STOPS[0], b = STOPS[STOPS.length - 1];
  for (let i = 0; i < STOPS.length - 1; i++) {
    if (p >= STOPS[i].p && p <= STOPS[i + 1].p) { a = STOPS[i]; b = STOPS[i + 1]; break; }
  }
  const t = b.p === a.p ? 0 : (p - a.p) / (b.p - a.p);
  for (const k of COL_KEYS) {
    const ca = a[k], cb = b[k], co = L[k];
    co[0] = ca[0] + (cb[0] - ca[0]) * t;
    co[1] = ca[1] + (cb[1] - ca[1]) * t;
    co[2] = ca[2] + (cb[2] - ca[2]) * t;
  }
  for (const k of NUM_KEYS) L[k] = a[k] + (b[k] - a[k]) * t;
}

// scratch colour helpers (write into preallocated arrays)
function mixTo(out, a, b, t) {
  if (t < 0) t = 0; else if (t > 1) t = 1;
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}
function mix3To(out, a, b, t, c, u) {
  out[0] = a[0] + (b[0] - a[0]) * t + c[0] * u;
  out[1] = a[1] + (b[1] - a[1]) * t + c[1] * u;
  out[2] = a[2] + (b[2] - a[2]) * t + c[2] * u;
  return out;
}

// deterministic smooth wind signal
function gustSignal(t) {
  let g = 0.86 + 0.19 * Math.sin(0.52 * t + 0.4) + 0.10 * Math.sin(1.13 * t + 1.3) +
    0.065 * Math.sin(2.31 * t + 2.1) + 0.04 * Math.sin(3.97 * t + 0.7) + 0.025 * Math.sin(6.1 * t + 1.9);
  const burst = Math.sin(0.21 * t + 0.9);
  if (burst > 0) g += 0.30 * burst * burst * burst * burst * burst;
  return Math.max(0.35, g);
}

// smooth Catmull-Rom path through flat array [x0,y0,x1,y1,...]
function pathSmooth(ctx, arr, n, closed, move) {
  if (move) ctx.moveTo(arr[0], arr[1]); else ctx.lineTo(arr[0], arr[1]);
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const i0 = closed ? (i - 1 + n) % n : (i > 0 ? i - 1 : 0);
    const i1 = i, i2 = (i + 1) % n, i3 = closed ? (i + 2) % n : (i + 2 < n ? i + 2 : n - 1);
    const x1 = arr[i1 * 2], y1 = arr[i1 * 2 + 1], x2 = arr[i2 * 2], y2 = arr[i2 * 2 + 1];
    const x0 = arr[i0 * 2], y0 = arr[i0 * 2 + 1], x3 = arr[i3 * 2], y3 = arr[i3 * 2 + 1];
    ctx.bezierCurveTo(x1 + (x2 - x0) / 6, y1 + (y2 - y0) / 6,
      x2 - (x3 - x1) / 6, y2 - (y3 - y1) / 6, x2, y2);
  }
  if (closed) ctx.closePath();
}

function foldPat(s) {
  return 0.76 * Math.sin(TAU * 1.30 * s + 0.62) + 0.24 * Math.sin(TAU * 2.55 * s + 2.05);
}

// ---------------------------------------------------------------------------
// Bird definitions (rear / underside silhouettes, wings spread left-right)
// ---------------------------------------------------------------------------
const BIRD_DEFS = [
  // bx, by (fraction of h above horizon), size (fraction of h), ax (fraction of w), ay, wx, wy, px, py, bank, bf, freq, period, flapLen, foff, base, dihedral
  { bx: 0.735, by: 0.070, size: 0.050, ax: 0.060, ay: 0.020, wx: 0.131, wy: 0.173, px: 0.4, py: 1.1, bank: 0.30, bf: 0.23, freq: 2.75, per: 6.8, fl: 2.2, foff: 0.3, base: 0.92, dih: 0.22 },
  { bx: 0.610, by: 0.125, size: 0.031, ax: 0.050, ay: 0.016, wx: 0.107, wy: 0.151, px: 2.1, py: 0.2, bank: -0.34, bf: 0.29, freq: 3.15, per: 5.4, fl: 1.6, foff: 2.9, base: 0.85, dih: 0.26 },
  { bx: 0.845, by: 0.100, size: 0.027, ax: 0.036, ay: 0.013, wx: 0.163, wy: 0.211, px: 4.2, py: 2.4, bank: 0.22, bf: 0.19, freq: 3.45, per: 7.6, fl: 2.0, foff: 5.1, base: 0.78, dih: 0.18 },
  { bx: 0.270, by: 0.090, size: 0.036, ax: 0.045, ay: 0.015, wx: 0.093, wy: 0.163, px: 1.2, py: 3.0, bank: -0.26, bf: 0.25, freq: 2.95, per: 6.1, fl: 1.9, foff: 4.0, base: 0.80, dih: 0.24 },
  { bx: 0.150, by: 0.142, size: 0.024, ax: 0.030, ay: 0.010, wx: 0.151, wy: 0.193, px: 5.0, py: 1.6, bank: 0.30, bf: 0.21, freq: 3.30, per: 8.4, fl: 2.4, foff: 1.2, base: 0.70, dih: 0.20 },
  { bx: 0.455, by: 0.062, size: 0.022, ax: 0.034, ay: 0.009, wx: 0.181, wy: 0.137, px: 0.7, py: 4.3, bank: -0.18, bf: 0.27, freq: 3.60, per: 5.9, fl: 1.7, foff: 3.3, base: 0.74, dih: 0.23 }
];

// ---------------------------------------------------------------------------
export function create() {
  const L = makeLight();
  const C = [0, 0, 0], C2 = [0, 0, 0], C3 = [0, 0, 0];

  // ---- hem chain (9 points, left -> right) ----
  const K = 9;
  const S = new Float32Array(K), HS = new Float32Array(K), HV0 = new Float32Array(K);
  for (let i = 0; i < K; i++) {
    const s = -1 + 2 * i / (K - 1);
    S[i] = s; HS[i] = s * 0.148; HV0[i] = 0.298 + 0.018 * s * s;
  }
  const HX = new Float32Array(K), HV = new Float32Array(K);
  const ffx = new Float32Array(K), ffy = new Float32Array(K), fvx = new Float32Array(K), fvy = new Float32Array(K);
  const sfx = new Float32Array(K), sfy = new Float32Array(K), svx = new Float32Array(K), svy = new Float32Array(K);

  // ---- hair locks ----
  const LOCK_SPEC = [
    // rx, rv, angDeg, len, width, bend, wRot, k, c, amp, freq, phase, rim, shade
    [-0.019, 0.990, 108, 0.042, 0.015, -0.45, -0.52, 150, 8.6, 0.10, 11.3, 0.2, 0, 0.55],
    [0.003, 0.994, 77, 0.045, 0.015, -0.52, -0.60, 165, 9.0, 0.13, 12.7, 1.4, 1, 0.35],
    [0.021, 0.990, 49, 0.046, 0.014, -0.38, -0.42, 140, 8.2, 0.14, 13.9, 2.6, 1, 0.8],
    [0.037, 0.977, 23, 0.043, 0.013, -0.32, -0.22, 130, 8.0, 0.16, 15.1, 0.9, 1, 1.0],
    [0.047, 0.957, -8, 0.035, 0.012, -0.38, -0.10, 125, 8.2, 0.19, 16.3, 3.4, 1, 1.0],
    [0.046, 0.935, -38, 0.028, 0.011, -0.28, 0.04, 120, 8.4, 0.17, 14.6, 4.8, 1, 0.8],
    [-0.041, 0.976, 136, 0.031, 0.012, -0.32, -0.42, 140, 8.4, 0.12, 12.1, 3.1, 0, 0.4],
    [-0.050, 0.950, 178, 0.027, 0.011, -0.22, -0.26, 125, 8.2, 0.13, 13.3, 5.2, 0, 0.25],
    [-0.013, 0.907, 262, 0.026, 0.013, 0.25, 0.46, 135, 8.6, 0.16, 14.2, 1.9, 0, 0.3],
    [0.013, 0.909, 289, 0.029, 0.012, 0.30, 0.44, 128, 8.4, 0.15, 15.4, 3.8, 1, 0.7]
  ];
  const NL = LOCK_SPEC.length;
  const lkA = new Float32Array(NL), lkV = new Float32Array(NL);

  // ---- scratch buffers (no per-frame allocations for geometry) ----
  const NMAX = 12, MROW = 5;
  const gx = new Float32Array((NMAX + 1) * (MROW + 1)), gv = new Float32Array((NMAX + 1) * (MROW + 1));
  const gpat = new Float32Array(NMAX + 1);
  const tmp2 = new Float32Array(2), tmp2b = new Float32Array(2);
  const hemPath = new Float32Array(33 * 2);
  const skirtRimGrad = [0, 0, 0], stripCol = [0, 0, 0], stripTop = [0, 0, 0];

  // ---- reflection offscreen ----
  let off = null, octx = null, offS = 0, offW = 0, offH = 0;
  const BX0 = -0.27, BX1 = 0.38, BV0 = -0.03, BV1 = 1.09;

  // ---- simulation state ----
  let prevPx = null, prevDown = false, puff = 0, gustHold = 0, pVX = 0;
  let warmed = false;

  function hemAt(s, out) {
    const f = (clamp(s, -1, 1) + 1) * 0.5 * (K - 1);
    let i = Math.floor(f); if (i > K - 2) i = K - 2; if (i < 0) i = 0;
    const t = f - i, t2 = t * t, t3 = t2 * t;
    const i0 = i > 0 ? i - 1 : 0, i3 = i + 2 < K ? i + 2 : K - 1;
    const c0 = -0.5 * t3 + t2 - 0.5 * t, c1 = 1.5 * t3 - 2.5 * t2 + 1;
    const c2 = -1.5 * t3 + 2 * t2 + 0.5 * t, c3 = 0.5 * t3 - 0.5 * t2;
    out[0] = c0 * HX[i0] + c1 * HX[i] + c2 * HX[i + 1] + c3 * HX[i3];
    out[1] = c0 * HV[i0] + c1 * HV[i] + c2 * HV[i + 1] + c3 * HV[i3];
  }

  function simStep(tEnd, dt, lat, puffF) {
    if (dt <= 0) return;
    const steps = Math.max(1, Math.min(6, Math.ceil(dt / (1 / 90))));
    const h = dt / steps;
    const h2 = h * h;
    for (let st = 0; st < steps; st++) {
      const tt = tEnd - dt + (st + 1) * h;
      for (let i = 0; i < K; i++) {
        const si = S[i], edge = Math.abs(si), bell = 0.5 + 0.5 * si;
        const wf = 0.42 + 0.58 * edge + 0.22 * bell;
        const fx_f = lat * wf * (0.50 * Math.sin(9.7 * tt - 4.2 * si + 0.5 * Math.sin(0.8 * tt)) +
          0.36 * Math.sin(14.6 * tt - 5.6 * si + 1.3) + 0.22 * Math.sin(19.9 * tt - 7.1 * si + 2.7)) + puffF * 2.4 * wf;
        const fy_f = lat * wf * (0.46 * Math.sin(11.3 * tt - 4.8 * si + 1.1) +
          0.32 * Math.sin(16.1 * tt - 6.2 * si + 0.2) + 0.20 * Math.sin(6.4 * tt - 2.9 * si + 2.0));
        const fx_s = lat * (0.14 + 0.22 * edge + 0.10 * bell) * (0.72 * Math.sin(1.05 * tt - 1.1 * si + 0.2) + 0.34 * Math.sin(0.57 * tt - 0.6 * si + 1.6));
        const fy_s = lat * (0.13 + 0.22 * edge + 0.11 * bell) * (0.62 * Math.sin(0.92 * tt - 1.4 * si + 2.2) + 0.32 * Math.sin(0.47 * tt - 0.7 * si + 0.4));
        fvx[i] += (fx_f - 155 * ffx[i] - 8.2 * fvx[i]) * h; ffx[i] += fvx[i] * h;
        fvy[i] += (fy_f - 150 * ffy[i] - 8.4 * fvy[i]) * h; ffy[i] += fvy[i] * h;
        svx[i] += (fx_s - 20 * sfx[i] - 2.4 * svx[i]) * h; sfx[i] += svx[i] * h;
        svy[i] += (fy_s - 19 * sfy[i] - 2.5 * svy[i]) * h; sfy[i] += svy[i] * h;
      }
      for (let j = 0; j < NL; j++) {
        const sp = LOCK_SPEC[j];
        const ph = sp[11], fq = sp[10];
        const F = lat * sp[9] * (0.62 * Math.sin(fq * tt + ph) + 0.38 * Math.sin(1.73 * fq * tt + 1.3 * ph + 0.5)) + puffF * 2.2 * sp[9];
        lkV[j] += (F - sp[7] * lkA[j] - sp[8] * lkV[j]) * h;
        lkA[j] += lkV[j] * h;
      }
      puffF *= 1 - 0.9 * h;
    }
    // guard against blow-up
    for (let i = 0; i < K; i++) {
      if (ffx[i] > 0.08) ffx[i] = 0.08; else if (ffx[i] < -0.08) ffx[i] = -0.08;
      if (ffy[i] > 0.08) ffy[i] = 0.08; else if (ffy[i] < -0.08) ffy[i] = -0.08;
      if (sfx[i] > 0.09) sfx[i] = 0.09; else if (sfx[i] < -0.09) sfx[i] = -0.09;
      if (sfy[i] > 0.09) sfy[i] = 0.09; else if (sfy[i] < -0.09) sfy[i] = -0.09;
    }
    if (h2 < 0) return;
  }

  function prewarm() {
    // settle springs at t=0..1.5 with steady golden wind so first frame is already wind-blown
    const lat = 0.95;
    let tt = 0;
    for (let i = 0; i < 90; i++) { simStep(tt + 1 / 60, 1 / 60, lat, 0); tt += 1 / 60; }
    warmed = true;
  }

  // -----------------------------------------------------------------------
  // Main draw
  // -----------------------------------------------------------------------
  function draw(f) {
    const ctx = f.ctx, w = Math.max(1, f.w), h = Math.max(1, f.h);
    const dpr = f.dpr || 1;
    const t = +f.t || 0;
    const still = !!f.still;
    const hi = f.quality !== 'low';
    const progress = clamp(+f.progress || 0, 0, 1);
    const rect = f.rect || { x: 0, y: 0, w, h };
    const ptr = f.pointer || { x: 0, y: 0, down: false, inside: false };

    // anchor
    const Fh = 0.202 * h;
    const fx = rect.x + rect.w * 0.51;
    let fy = rect.y + rect.h * 0.831;
    const fyMax = h * (w > h * 1.86 ? .824 : .84);
    if (fy > fyMax) fy = fyMax;
    if (fy < h * 0.55) fy = h * 0.55;

    evalLight(L, progress);
    const keyI = L.keyI;

    // ---- pointer interaction & wind ----
    const px = ptr.x || 0, down = !!ptr.down, inside = !!ptr.inside;
    let dt = clamp(+f.dt || 0, 0, 0.05);
    if (still) dt = 0;
    if (!warmed) prewarm();
    // smoothed pointer velocity (for cloth puffs)
    if (prevPx !== null && dt > 0) {
      const vx = clamp((px - prevPx) / dt, -2400, 2400);
      pVX += (vx - pVX) * Math.min(1, dt * 11);
    } else if (dt === 0) {
      pVX *= 0.6;
    }
    prevPx = px;
    const holdTarget = down ? (inside ? 1 : 0.55) : 0;
    if (dt > 0) gustHold += (holdTarget - gustHold) * Math.min(1, dt * 3.6);
    else gustHold = holdTarget;
    prevDown = down;

    const gsig = gustSignal(t);
    const W = Math.max(0.22, gsig * (1 + 0.78 * gustHold));
    const pbias = inside ? clamp((fx - px) / (w * 0.42), -1, 1) * 0.40 : 0;
    const lat = W * (0.96 + 0.12 * Math.sin(0.37 * t + 1.2)) + pbias * (0.55 + 0.45 * gustHold);
    // puff impulse from horizontal pointer sweeps
    let puffF = 0;
    if (dt > 0) {
      const target = clamp(pVX / 1100, -1.5, 1.5);
      puffF = target * 1.6 * (inside ? 1 : 0.5);
      puff += (puffF - puff) * Math.min(1, dt * 18);
      const pf = puff;
      simStep(t, dt, lat, pf);
    }

    // ---- hem static pose + dynamics -> HX/HV ----
    const aW = Math.abs(lat);
    for (let i = 0; i < K; i++) {
      const si = S[i], bell = 0.5 + 0.5 * si, edge = Math.abs(si);
      const dx = lat * (0.022 + 0.026 * bell + 0.014 * edge * (0.5 + 0.5 * bell));
      let dv = aW * (0.009 + 0.030 * edge * edge + 0.014 * bell * edge) +
        0.008 * W * Math.sin(2.1 * si + 0.9 + 0.35 * Math.sin(0.5 * t)) +
        0.006 * W * Math.sin(2.6 * si - 0.9 + 0.5 * Math.sin(0.42 * t));
      const dynX = ffx[i] + sfx[i], dynV = ffy[i] + sfy[i];
      HX[i] = HS[i] + dx + dynX;
      HV[i] = HV0[i] + Math.max(dv + dynV, -0.016);
    }

    // ---- pose record passed to figure / reflection renderers ----
    P.Fh = Fh; P.fx = fx; P.fy = fy; P.t = t; P.W = W; P.lat = lat; P.gust = gustHold; P.dt = dt;
    P.gsig = gsig; P.h = h; P.w = w;

    ctx.save();
    // 1) reflection & wet-sand shadow (below feet)
    const reflMax = Math.min(1.05, (h - fy) / Fh + 0.05);
    if (reflMax > 0.02) {
      if (off === null) {
        off = document.createElement('canvas');
        octx = off.getContext('2d');
      }
      const scalePx = Fh * (hi ? 1.0 : 0.72);
      const nw = Math.max(8, Math.ceil((BX1 - BX0) * scalePx));
      const nh = Math.max(8, Math.ceil((BV1 - BV0) * scalePx));
      if (nw !== offW || nh !== offH) {
        off.width = nw; off.height = nh; offW = nw; offH = nh; offS = scalePx;
      } else if (Math.abs(offS - scalePx) > 0.01) {
        offS = scalePx;
      }
      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.clearRect(0, 0, offW, offH);
      octx.setTransform(offS, 0, 0, -offS, -BX0 * offS, BV1 * offS);
      drawFigure(octx, L, hi ? 1 : 0, true, keyI);

      drawReflection(ctx, L, hi, reflMax, keyI);
    }
    // 2) the figure itself
    ctx.save();
    ctx.translate(fx, fy);
    ctx.scale(Fh, -Fh);
    drawFigure(ctx, L, hi ? 2 : 1, false, keyI);
    ctx.restore();

    // 3) birds
    drawBirds(ctx, L, rect, h, w, t, dt, still, hi, keyI);

    ctx.restore();
  }

  const P = { Fh: 0, fx: 0, fy: 0, t: 0, W: 1, lat: 1, gust: 0, dt: 0, gsig: 1, h: 0, w: 0 };

  // -----------------------------------------------------------------------
  // Wet sand reflection (strips from offscreen flipped figure)
  // -----------------------------------------------------------------------
  function drawReflection(ctx, L, hi, maxD, keyI) {
    const Fh = P.Fh, fx = P.fx, fy = P.fy, t = P.t;
    const reflA = L.reflA;
    // soft wet shadow column below feet
    const sh = L.reflSh;
    const colH = maxD * Fh;
    ctx.save();
    // A diffuse umbra on wet sand, strongest under the heels.
    ctx.save();
    ctx.translate(fx, fy);
    ctx.scale(Fh * .245, colH);
    const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    pool.addColorStop(0, rgba(sh, .31 * reflA));
    pool.addColorStop(.57, rgba(sh, .09 * reflA));
    pool.addColorStop(1, rgba(sh, 0));
    ctx.fillStyle = pool;
    ctx.fillRect(-1, -.08, 2, 1.08);
    ctx.restore();

    // mirrored figure in slices
    const ddPx = hi ? Math.max(1.8, Fh * 0.0115) : Math.max(2.6, Fh * 0.017);
    const sPerUnit = offS, cssPerUnit = Fh;
    const widenK = 0.10;
    const vScale = 0.94;
    const baseRatio = Fh / sPerUnit;
    let y = 0;

    while (y < colH) {
      const d0 = y / Fh, d1 = (y + ddPx) / Fh;
      if (d0 > maxD) break;
      const dMid = (d0 + d1) * 0.5;
      const edge = smooth(0.0, 0.07, dMid);
      const amp = (0.0022 + 0.024 * dMid) * edge;
      const rip = amp * (0.62 * Math.sin(dMid * 24 - t * 2.1 + 0.6 * Math.sin(dMid * 5.3 + t * 0.33)) +
        0.38 * Math.sin(dMid * 41 + t * 2.9 + 1.7));
      const aMod = 0.80 + 0.20 * Math.sin(dMid * 46 - t * 1.25 + 1.15 * Math.sin(dMid * 9 + t * 0.5));
      const prof = 1 - 0.88 * smooth(0.0, 1.0, Math.pow(Math.min(1, dMid), 1.12));
      let a = reflA * prof * aMod;
      if (a < 0.012) { y += ddPx; continue; }
      // source rows (upright offscreen, mirrored vertically about ground line v=0)
      let sy0 = (BV1 - d1) * sPerUnit, sy1 = (BV1 - d0) * sPerUnit;
      if (sy1 <= 0) break;
      if (sy0 < 0) sy0 = 0;
      const shSrc = sy1 - sy0;
      if (shSrc <= 0.05) { y += ddPx; break; }
      // vertical mapping: keep slice thickness matched to source
      const dh = ddPx * vScale + 0.45;
      const widen = 1 + widenK * dMid;
      const dxs = fx + BX0 * Fh * widen + rip * Fh;
      const dw = offW * baseRatio * widen;
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.drawImage(off, 0, sy0, offW, shSrc, dxs, fy + d0 * Fh * vScale, dw, dh);
      y += ddPx;
    }
    ctx.globalAlpha = 1;

    // contact occlusion under the shoes
    ctx.save();
    ctx.translate(fx, fy - 0.004 * Fh);
    ctx.scale(1, 0.16);
    const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.20 * Fh);
    rg.addColorStop(0, rgba(sh, 0.62 * L.contactA + 0.08));
    rg.addColorStop(0.45, rgba(sh, 0.34 * L.contactA));
    rg.addColorStop(1, rgba(sh, 0));
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, 0.20 * Fh, 0, TAU);
    ctx.fill();
    ctx.restore();
    // tiny crisp feet contact shadows
    ctx.fillStyle = rgba(sh, 0.5 * L.contactA);
    ctx.beginPath();
    ctx.ellipse(fx - 0.049 * Fh, fy - 0.002 * Fh, 0.032 * Fh, 0.006 * Fh, 0, 0, TAU);
    ctx.ellipse(fx + 0.057 * Fh, fy - 0.002 * Fh, 0.032 * Fh, 0.006 * Fh, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // -----------------------------------------------------------------------
  // Figure (drawn in local coordinates: x right, v up, units of figure height)
  // -----------------------------------------------------------------------
  function drawFigure(ctx, L, detail, refl, keyI) {
    const t = P.t, W = P.W, lat = P.lat, gust = P.gust;
    const keyAt = (s) => smooth(-0.62, 0.95, s) * (0.35 + 0.65 * keyI);

    // ============ 1. LEGS & SHOES ============
    drawLeg(ctx, L, -1, -0.052, detail, refl, keyI, keyAt);
    drawLeg(ctx, L, 1, 0.052, detail, refl, keyI, keyAt);

    // ============ 2. COAT TORSO ============
    drawTorso(ctx, L, detail, refl, keyI, keyAt);

    // ============ 3. COAT SKIRT ============
    drawSkirt(ctx, L, detail, refl, keyI, keyAt);

    // ============ 4. BELT ============
    drawBelt(ctx, L, detail, refl, keyI, keyAt);

    // ============ 5. SLEEVES ============
    drawSleeve(ctx, L, 1, detail, refl, keyI, keyAt);
    drawSleeve(ctx, L, -1, detail, refl, keyI, keyAt);

    // ============ 6. NECK, COLLAR, EARS, HEAD & HAIR ============
    drawHead(ctx, L, detail, refl, keyI, keyAt);
  }

  // ---- legs / shoes ----
  function drawLeg(ctx, L, side, cx, detail, refl, keyI, keyAt) {
    const shX = cx + side * 0.004;
    // ---- shoe ----
    // One heel bears more weight. The toe of the other shoe turns outward.
    ctx.fillStyle = rgb(L.sh0);
    ctx.beginPath();
    ctx.moveTo(shX - side * .022, .002);
    ctx.quadraticCurveTo(shX + side * .033, -.003, shX + side * (side < 0 ? .049 : .040), .008);
    ctx.quadraticCurveTo(shX + side * .052, .022, shX + side * .016, .033);
    ctx.closePath();
    ctx.fill();
    // heel block / sole
    ctx.fillStyle = rgb(L.sh0);
    ctx.beginPath();
    ctx.moveTo(shX - 0.025, 0.001);
    ctx.lineTo(shX + 0.026, 0.001);
    ctx.lineTo(shX + 0.024, 0.024);
    ctx.lineTo(shX - 0.023, 0.024);
    ctx.closePath();
    ctx.fill();
    // heel counter
    const sg = ctx.createLinearGradient(shX - 0.026, 0, shX + 0.028, 0);
    sg.addColorStop(0, rgb(L.sh0));
    sg.addColorStop(0.55, rgb(mixTo(C, L.sh0, L.sh1, 0.55 + 0.15 * side)));
    sg.addColorStop(1, rgb(mixTo(C, L.sh1, side > 0 ? L.rim2 : L.tr2, side > 0 ? 0.30 : 0.18)));
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(shX - 0.0235, 0.022);
    ctx.bezierCurveTo(shX - 0.0245, 0.036, shX - 0.022, 0.050, shX - 0.014, 0.057);
    ctx.bezierCurveTo(shX - 0.004, 0.062, shX + 0.008, 0.061, shX + 0.017, 0.056);
    ctx.bezierCurveTo(shX + 0.024, 0.048, shX + 0.025, 0.034, shX + 0.024, 0.022);
    ctx.closePath();
    ctx.fill();
    // sole crease line + top highlight
    ctx.strokeStyle = rgba(L.c0, 0.75);
    ctx.lineWidth = 0.004;
    ctx.beginPath(); ctx.moveTo(shX - 0.024, 0.0235); ctx.lineTo(shX + 0.025, 0.024); ctx.stroke();
    if (detail >= 1) {
      ctx.strokeStyle = rgba(side > 0 ? L.rim2 : L.tr2, side > 0 ? 0.55 * keyI : 0.22);
      ctx.lineWidth = 0.0042;
      ctx.beginPath();
      ctx.moveTo(shX + side * 0.021, 0.030);
      ctx.quadraticCurveTo(shX + side * 0.022, 0.048, shX + side * 0.012, 0.057);
      ctx.stroke();
      ctx.strokeStyle = rgba(L.sh0, 0.6);
      ctx.lineWidth = 0.0035;
      ctx.beginPath(); ctx.moveTo(shX, 0.024); ctx.lineTo(shX - side * 0.001, 0.052); ctx.stroke();
    }

    // ---- trouser leg ----
    const top = 0.47, cuf = 0.052;
    const wTop = 0.043, wKnee = 0.037, wCalf = 0.033, wCuf = 0.032;
    const cTop = cx * .87, cKnee = cx + (side > 0 ? .003 : -.005), cCuf = cx + .008 * side;
    const xL = cCuf - wCuf, xR = cCuf + wCuf;
    const tg = ctx.createLinearGradient(cx - 0.036, 0, cx + 0.038, 0);
    tg.addColorStop(0, rgb(L.tr0));
    tg.addColorStop(0.42, rgb(mixTo(C, L.tr0, L.tr1, 0.80)));
    tg.addColorStop(0.78, rgb(mixTo(C, L.tr1, L.tr2, 0.55 + 0.2 * side)));
    tg.addColorStop(1, rgb(mixTo(C, L.tr2, L.c2, 0.25)));
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(cTop - wTop, top);
    ctx.bezierCurveTo(cKnee - wKnee - 0.002, 0.34, cKnee - wKnee, 0.30, cKnee - wKnee, 0.272);
    ctx.bezierCurveTo(cKnee - wKnee - 0.001, 0.24, cCuf - wCalf, 0.20, cCuf - wCalf + 0.0005, 0.15);
    ctx.bezierCurveTo(xL + 0.0002, 0.115, xL - 0.0015, 0.092, xL - 0.001, cuf + 0.004);
    ctx.quadraticCurveTo(cCuf, cuf - 0.004, xR + 0.0005, cuf + 0.003);
    ctx.bezierCurveTo(cCuf + wCuf + 0.0016, 0.09, cCuf + wCalf + 0.0002, 0.118, cCuf + wCalf, 0.15);
    ctx.bezierCurveTo(cCuf + wCalf, 0.20, cKnee + wKnee + 0.001, 0.24, cKnee + wKnee, 0.272);
    ctx.bezierCurveTo(cKnee + wKnee + 0.0005, 0.305, cTop + wTop, 0.35, cTop + wTop, top);
    ctx.closePath();
    ctx.fill();

    if (detail >= 1) {
      ctx.save();
      ctx.clip();
      // subtle back-of-knee creases
      ctx.lineCap = 'round';
      for (let k = 0; k < 2; k++) {
        const vy = 0.268 - k * 0.028;
        ctx.strokeStyle = rgba(L.tr0, 0.42 - k * 0.1);
        ctx.lineWidth = 0.0075;
        ctx.beginPath();
        ctx.moveTo(cx - wKnee * 0.75, vy + 0.012);
        ctx.quadraticCurveTo(cx + 0.002, vy - 0.004 - k * 0.004, cx + wKnee * 0.8, vy + 0.006);
        ctx.stroke();
        ctx.strokeStyle = rgba(L.tr2, 0.20);
        ctx.lineWidth = 0.005;
        ctx.beginPath();
        ctx.moveTo(cx - wKnee * 0.55, vy + 0.018);
        ctx.quadraticCurveTo(cx + 0.002, vy + 0.003 - k * 0.004, cx + wKnee * 0.62, vy + 0.012);
        ctx.stroke();
      }
      // pressed centre crease + wool drape along leg
      ctx.strokeStyle = rgba(L.tr0, 0.30);
      ctx.lineWidth = 0.006;
      ctx.beginPath();
      ctx.moveTo(cx + 0.002, 0.265);
      ctx.quadraticCurveTo(cx + 0.006, 0.18, cx + 0.004, 0.088);
      ctx.stroke();
      ctx.strokeStyle = rgba(L.tr2, 0.16 + 0.12 * side);
      ctx.lineWidth = 0.006;
      ctx.beginPath();
      ctx.moveTo(cx + 0.012, 0.26);
      ctx.quadraticCurveTo(cx + 0.016, 0.18, cx + 0.013, 0.09);
      ctx.stroke();
      // cuff band
      ctx.strokeStyle = rgba(L.tr0, 0.55);
      ctx.lineWidth = 0.006;
      ctx.beginPath();
      ctx.moveTo(xL - 0.004, 0.092);
      ctx.quadraticCurveTo(cCuf, 0.086, xR + 0.004, 0.091);
      ctx.stroke();
      ctx.strokeStyle = rgba(L.tr2, 0.25);
      ctx.lineWidth = 0.0035;
      ctx.beginPath();
      ctx.moveTo(xL + 0.002, 0.097);
      ctx.quadraticCurveTo(cCuf, 0.091, xR - 0.002, 0.096);
      ctx.stroke();
      // rim light wrap on the right-hand side of the leg
      const rg = ctx.createLinearGradient(cx + 0.012, 0, cx + 0.036, 0);
      const rimSide = side > 0 ? 1 : 0.38;
      rg.addColorStop(0, rgba(L.rim2, 0));
      rg.addColorStop(0.72, rgba(L.rim2, 0.22 * rimSide * keyI));
      rg.addColorStop(1, rgba(L.rim1, 0.55 * rimSide * keyI));
      ctx.fillStyle = rg;
      ctx.fillRect(cx - 0.01, 0.06, 0.06, 0.42);
      // underside hem shadow near coat
      const dg = ctx.createLinearGradient(0, 0.40, 0, 0.33);
      dg.addColorStop(0, rgba(L.c0, 0.45));
      dg.addColorStop(1, rgba(L.c0, 0));
      ctx.fillStyle = dg;
      ctx.fillRect(cx - 0.04, 0.33, 0.08, 0.14);
      ctx.restore();
    }
    // crisp rim edge on right side of right leg
    if (side > 0) {
      ctx.strokeStyle = rgba(L.rim1, 0.62 * keyI);
      ctx.lineWidth = 0.0042;
      ctx.beginPath();
      ctx.moveTo(cKnee + wKnee + 0.0005, 0.318);
      ctx.bezierCurveTo(cCuf + wCalf, 0.26, cCuf + wCalf + 0.0002, 0.20, cCuf + wCalf, 0.15);
      ctx.bezierCurveTo(cCuf + wCalf + 0.0002, 0.118, cCuf + wCuf + 0.0016, 0.092, xR + 0.0005, 0.077);
      ctx.stroke();
    } else if (!refl) {
      ctx.strokeStyle = rgba(L.rim2, 0.34 * keyI);
      ctx.lineWidth = 0.0036;
      ctx.beginPath();
      ctx.moveTo(cKnee + wKnee, 0.30);
      ctx.bezierCurveTo(cCuf + wCalf, 0.24, cCuf + wCalf, 0.2, cCuf + wCalf, 0.15);
      ctx.bezierCurveTo(cCuf + wCalf, 0.118, cCuf + wCuf, 0.09, xR + 0.0005, 0.078);
      ctx.stroke();
    }
  }

  // ---- torso / yoke / epaulettes ----
  function torsoPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(-0.010, 0.850);
    ctx.bezierCurveTo(-0.045, 0.850, -0.085, 0.842, -0.118, 0.829);
    ctx.bezierCurveTo(-0.132, 0.823, -0.142, 0.808, -0.142, 0.788);
    ctx.bezierCurveTo(-0.142, 0.766, -0.132, 0.742, -0.124, 0.716);
    ctx.bezierCurveTo(-0.116, 0.690, -0.108, 0.660, -0.103, 0.632);
    ctx.lineTo(-0.100, 0.596);
    ctx.lineTo(0.100, 0.596);
    ctx.lineTo(0.103, 0.632);
    ctx.bezierCurveTo(0.108, 0.660, 0.116, 0.690, 0.124, 0.716);
    ctx.bezierCurveTo(0.132, 0.742, 0.142, 0.766, 0.142, 0.788);
    ctx.bezierCurveTo(0.142, 0.808, 0.132, 0.823, 0.118, 0.829);
    ctx.bezierCurveTo(0.085, 0.842, 0.045, 0.850, 0.010, 0.850);
    ctx.closePath();
  }

  function drawTorso(ctx, L, detail, refl, keyI, keyAt) {
    torsoPath(ctx);
    const g = ctx.createLinearGradient(-0.146, 0.76, 0.146, 0.74);
    g.addColorStop(0, rgb(L.c0));
    g.addColorStop(0.26, rgb(mixTo(C, L.c0, L.c1, 0.78)));
    g.addColorStop(0.55, rgb(L.c1));
    g.addColorStop(0.82, rgb(mixTo(C, L.c1, L.c2, 0.62)));
    g.addColorStop(1, rgb(mixTo(C, L.c2, L.c3, 0.26)));
    ctx.fillStyle = g;
    ctx.fill();

    ctx.save();
    torsoPath(ctx);
    ctx.clip();
    // vertical ambient falloff + top sky sheen
    const vg = ctx.createLinearGradient(0, 0.852, 0, 0.598);
    vg.addColorStop(0, rgba(L.c2, 0.26));
    vg.addColorStop(0.32, rgba(L.c2, 0.06));
    vg.addColorStop(0.78, rgba(L.c0, 0.22));
    vg.addColorStop(1, rgba(L.c0, 0.52));
    ctx.fillStyle = vg;
    ctx.fillRect(-0.16, 0.58, 0.32, 0.28);

    // ---- yoke (storm shield) ----
    ctx.beginPath();
    ctx.moveTo(-0.132, 0.806);
    ctx.bezierCurveTo(-0.098, 0.828, -0.052, 0.843, -0.020, 0.847);
    ctx.lineTo(0.020, 0.847);
    ctx.bezierCurveTo(0.052, 0.843, 0.098, 0.828, 0.132, 0.806);
    ctx.bezierCurveTo(0.126, 0.789, 0.120, 0.776, 0.109, 0.765);
    ctx.bezierCurveTo(0.070, 0.750, 0.030, 0.742, 0.004, 0.741);
    ctx.bezierCurveTo(-0.030, 0.742, -0.070, 0.750, -0.109, 0.765);
    ctx.bezierCurveTo(-0.120, 0.776, -0.126, 0.789, -0.132, 0.806);
    ctx.closePath();
    const yg = ctx.createLinearGradient(-0.10, 0.84, 0.12, 0.75);
    yg.addColorStop(0, rgba(L.c1, 0.36));
    yg.addColorStop(0.5, rgba(L.c2, 0.26));
    yg.addColorStop(1, rgba(L.c3, 0.20 + 0.14 * keyI));
    ctx.fillStyle = yg;
    ctx.fill();

    // yoke lower edge: soft shadow + lit lip
    const yEdge = (off) => {
      ctx.beginPath();
      ctx.moveTo(-0.111, 0.765 - off);
      ctx.bezierCurveTo(-0.070, 0.750 - off, -0.030, 0.742 - off, 0.004, 0.741 - off);
      ctx.bezierCurveTo(0.030, 0.742 - off, 0.070, 0.750 - off, 0.111, 0.765 - off);
    };
    ctx.lineCap = 'round';
    yEdge(0.007); ctx.strokeStyle = rgba(L.c0, 0.30); ctx.lineWidth = 0.015; ctx.stroke();
    if (detail >= 1) {
      yEdge(0.003); ctx.strokeStyle = rgba(L.c0, 0.42); ctx.lineWidth = 0.007; ctx.stroke();
      yEdge(-0.002); ctx.strokeStyle = rgba(L.c3, 0.42 + 0.2 * keyI); ctx.lineWidth = 0.0038; ctx.stroke();
    }
    // yoke top seam
    ctx.beginPath();
    ctx.moveTo(-0.122, 0.810);
    ctx.bezierCurveTo(-0.092, 0.829, -0.050, 0.841, -0.020, 0.845);
    ctx.lineTo(0.020, 0.845);
    ctx.bezierCurveTo(0.050, 0.841, 0.092, 0.829, 0.122, 0.810);
    ctx.strokeStyle = rgba(L.c0, 0.35); ctx.lineWidth = 0.005; ctx.stroke();

    // upper-back vertical drape creases toward belt
    if (detail >= 1) {
      const creases = [[-0.060, 0.762, -0.040, 0.636, -0.25], [-0.018, 0.748, -0.012, 0.640, 0.2],
        [0.030, 0.746, 0.022, 0.636, 0.5], [0.074, 0.756, 0.055, 0.636, -0.2]];
      for (let k = 0; k < creases.length; k++) {
        const c = creases[k];
        ctx.beginPath();
        ctx.moveTo(c[0], c[1]);
        ctx.quadraticCurveTo((c[0] + c[2]) * 0.5 + c[4] * 0.02, (c[1] + c[3]) * 0.5, c[2], c[3]);
        ctx.strokeStyle = rgba(L.c0, 0.36); ctx.lineWidth = 0.0085; ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(c[0] + 0.008, c[1] - 0.004);
        ctx.quadraticCurveTo((c[0] + c[2]) * 0.5 + c[4] * 0.02 + 0.009, (c[1] + c[3]) * 0.5, c[2] + 0.007, c[3]);
        ctx.strokeStyle = rgba(c[4] > 0 ? L.c3 : L.c2, c[4] > 0 ? 0.28 + 0.15 * keyI : 0.18);
        ctx.lineWidth = 0.0048; ctx.stroke();
      }
      // centre back seam
      ctx.beginPath();
      ctx.moveTo(0.004, 0.741); ctx.quadraticCurveTo(0.006, 0.70, 0.002, 0.634);
      ctx.strokeStyle = rgba(L.c0, 0.34); ctx.lineWidth = 0.0045; ctx.stroke();
    }

    // right flank warm wrap inside torso
    const wrap = ctx.createLinearGradient(0.085, 0, 0.145, 0);
    wrap.addColorStop(0, rgba(L.rim2, 0));
    wrap.addColorStop(0.7, rgba(L.rim2, 0.22 * keyI));
    wrap.addColorStop(1, rgba(L.rim1, 0.50 * keyI));
    ctx.fillStyle = wrap;
    ctx.fillRect(0.08, 0.59, 0.07, 0.27);
    ctx.restore();

    // epaulettes
    if (detail >= 1) {
      for (let s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.moveTo(s * 0.050, 0.8505);
        ctx.lineTo(s * 0.112, 0.8325);
        ctx.lineTo(s * 0.114, 0.822);
        ctx.lineTo(s * 0.050, 0.840);
        ctx.closePath();
        ctx.fillStyle = rgb(mixTo(C, L.c1, L.c2, s > 0 ? 0.66 : 0.38));
        ctx.fill();
        ctx.strokeStyle = rgba(L.c0, 0.5); ctx.lineWidth = 0.004;
        ctx.beginPath(); ctx.moveTo(s * 0.050, 0.838); ctx.lineTo(s * 0.114, 0.820); ctx.stroke();
        // tiny button
        ctx.fillStyle = rgba(s > 0 ? L.rim2 : L.c1, s > 0 ? 0.75 : 0.6);
        ctx.beginPath(); ctx.arc(s * 0.052, 0.845, 0.0042, 0, TAU); ctx.fill();
      }
    }

    // shoulder / right contour rim
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.020, 0.849);
    ctx.bezierCurveTo(0.050, 0.848, 0.088, 0.841, 0.118, 0.829);
    ctx.bezierCurveTo(0.132, 0.823, 0.142, 0.808, 0.142, 0.788);
    ctx.bezierCurveTo(0.142, 0.770, 0.136, 0.752, 0.130, 0.738);
    ctx.strokeStyle = rgba(L.rim1, 0.78 * keyI); ctx.lineWidth = 0.0052; ctx.stroke();
    if (!refl) {
      ctx.beginPath();
      ctx.moveTo(0.028, 0.852);
      ctx.bezierCurveTo(0.052, 0.851, 0.088, 0.845, 0.116, 0.834);
      ctx.strokeStyle = rgba(L.rim2, 0.34 * keyI); ctx.lineWidth = 0.014; ctx.stroke();
      // faint cool edge on left shoulder
      ctx.beginPath();
      ctx.moveTo(-0.088, 0.840);
      ctx.bezierCurveTo(-0.104, 0.835, -0.116, 0.830, -0.126, 0.822);
      ctx.strokeStyle = rgba(L.rimC, 0.42); ctx.lineWidth = 0.004; ctx.stroke();
    }
  }

  // ---- skirt (multi-point cloth grid, vent, hem thickness) ----
  function drawSkirt(ctx, L, detail, refl, keyI, keyAt) {
    const t = P.t, W = P.W, lat = P.lat;
    const n = detail === 0 ? 8 : NMAX;
    const M = MROW;
    const Wc = clamp(W, 0.3, 1.7);
    const foldAmp = (0.010 + 0.0065 * Wc) * (0.85 + 0.15 * clamp(lat, -1, 1.5));
    const billowBase = lat * 0.017;

    // build grid
    for (let i = 0; i <= n; i++) {
      const s = -1 + 2 * i / n;
      gpat[i] = foldPat(s);
      hemAt(s, tmp2);
      const Hx = tmp2[0], Hv = tmp2[1];
      const Bx = s * 0.099, Bv = 0.606 - (1 - s * s) * 0.002;
      const bell = 0.5 + 0.5 * s, edge = Math.abs(s);
      const bill = billowBase * (0.45 + 0.55 * bell);
      for (let r = 0; r <= M; r++) {
        const u = r / M;
        const us = Math.pow(u, 0.92);
        let x = Bx + (Hx - Bx) * us + bill * Math.sin(PI * Math.pow(u, 0.82));
        x += gpat[i] * foldAmp * Math.pow(u, 1.25);
        x += 0.0035 * W * Math.sin(TAU * 1.15 * s + 1.4 - 0.85 * t) * u * u * (0.4 + 0.6 * edge);
        const v = Bv + (Hv - Bv) * u;
        gx[i * (M + 1) + r] = x; gv[i * (M + 1) + r] = v;
      }
    }

    // silhouette path helper (column 0 down, hem curve, column n up)
    const skirtPath = (draw) => {
      if (draw) ctx.beginPath();
      const at = (i, r) => (i * (M + 1) + r) * 2;
      // column 0 (left edge), top -> hem
      let k = 0;
      if (draw) ctx.moveTo(gx[0], gv[0]); else ctx.lineTo(gx[0], gv[0]);
      for (let r = 1; r <= M; r++) { if (draw) ctx.lineTo(gx[r], gv[r]); else ctx.lineTo(gx[r], gv[r]); }
      // hem curve left -> right (true hem curve samples, including corners)
      const NS = 24;
      hemAt(-1, tmp2b);
      if (draw) ctx.lineTo(tmp2b[0], tmp2b[1]); else ctx.lineTo(tmp2b[0], tmp2b[1]);
      for (let j = 1; j <= NS; j++) {
        const s = -1 + 2 * j / NS;
        hemAt(s, tmp2b);
        if (draw) ctx.lineTo(tmp2b[0], tmp2b[1]); else ctx.lineTo(tmp2b[0], tmp2b[1]);
      }
      // column n hem -> top
      const base = n * (M + 1);
      for (let r = M; r >= 0; r--) {
        const x = gx[base + r], y = gv[base + r];
        if (draw) ctx.lineTo(x, y); else ctx.lineTo(x, y);
      }
      if (draw) ctx.closePath();
      return at;
    };

    // base fill
    skirtPath(true);
    const bg = ctx.createLinearGradient(-0.04, 0.74, 0.02, 0.30);
    bg.addColorStop(0, rgb(mixTo(C, L.c0, L.c1, 0.6)));
    bg.addColorStop(0.55, rgb(L.c1));
    bg.addColorStop(1, rgb(mixTo(C, L.c1, L.c2, 0.35)));
    ctx.fillStyle = bg;
    ctx.fill();

    // strips
    ctx.lineJoin = 'round';
    for (let i = 0; i < n; i++) {
      const sL = -1 + 2 * i / n, sR = -1 + 2 * (i + 1) / n, sM = (sL + sR) * 0.5;
      const amb = 0.5 + 0.5 * smooth(-1, 1, sM);
      const kAt = keyAt(sM);
      // base ambient (top of strip)
      mix3To(stripTop, L.c0, L.c1, 0.30 + 0.66 * amb, L.c2, 0.10 + 0.14 * amb);
      // fold slope: negative dz => right-facing -> catches key light
      const lit = clamp((gpat[i] - gpat[i + 1]) * 0.85, -1, 1);
      const tLit = Math.max(0, lit) * (0.20 + 0.72 * kAt);
      const tDark = Math.max(0, -lit) * 0.60;
      // bottom colour
      stripCol[0] = stripTop[0]; stripCol[1] = stripTop[1]; stripCol[2] = stripTop[2];
      C2[0] = stripCol[0]; C2[1] = stripCol[1]; C2[2] = stripCol[2];
      mixTo(C3, C2, L.c3, tLit);
      mixTo(stripCol, C3, L.c0, tDark);
      // subtle downwind flare warmth on billowing side
      if (lat > 0.2) {
        const flare = smooth(-0.1, 1.0, sM) * 0.10 * Math.min(1.3, W);
        stripCol[0] += L.c2[0] * flare; stripCol[1] += L.c2[1] * flare; stripCol[2] += L.c2[2] * flare;
      }
      const a0 = i * (M + 1), a1 = (i + 1) * (M + 1);
      const gx0 = gx[a0], gv0 = gv[a0], gxm = (gx[a0] + gx[a1]) * 0.5, gvm = (gv[a0] + gv[a1]) * 0.5;
      const gx1 = (gx[a0 + M] + gx[a1 + M]) * 0.5, gv1 = (gv[a0 + M] + gv[a1 + M]) * 0.5;
      const sg = ctx.createLinearGradient(gxm, gvm, gx1, gv1);
      sg.addColorStop(0, rgb(stripTop));
      sg.addColorStop(0.42, rgb(mixTo(C, stripTop, stripCol, 0.62)));
      sg.addColorStop(1, rgb(stripCol));
      ctx.fillStyle = sg;
      ctx.strokeStyle = sg;
      ctx.lineWidth = 0.0016;
      ctx.beginPath();
      ctx.moveTo(gx[a0], gv[a0]);
      for (let r = 1; r <= M; r++) ctx.lineTo(gx[a0 + r], gv[a0 + r]);
      for (let r = M; r >= 0; r--) ctx.lineTo(gx[a1 + r] + 0.0007, gv[a1 + r]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // crease / ridge strokes along inner columns
    ctx.lineCap = 'round';
    for (let i = 1; i < n; i++) {
      const s = -1 + 2 * i / n;
      const p = gpat[i], pl = gpat[i - 1], pr = gpat[i + 1];
      const kAt = keyAt(s);
      const a0 = i * (M + 1);
      if (p >= pl && p >= pr) {
        // ridge: warm highlight on the flank catching the sun
        const a = 0.22 + 0.52 * kAt;
        ctx.beginPath();
        ctx.moveTo(gx[a0 + 1], gv[a0 + 1]);
        for (let r = 2; r <= M; r++) ctx.lineTo(gx[a0 + r], gv[a0 + r]);
        if (detail >= 1) { ctx.strokeStyle = rgba(L.c3, a * 0.45); ctx.lineWidth = 0.013; ctx.stroke(); }
        ctx.strokeStyle = rgba(mixTo(C, L.c3, L.rim1, 0.30), a); ctx.lineWidth = 0.0046; ctx.stroke();
      } else if (p <= pl && p <= pr) {
        ctx.beginPath();
        ctx.moveTo(gx[a0], gv[a0]);
        for (let r = 1; r <= M; r++) ctx.lineTo(gx[a0 + r], gv[a0 + r]);
        ctx.strokeStyle = rgba(L.c0, 0.55); ctx.lineWidth = 0.0075; ctx.stroke();
        if (detail >= 1) {
          ctx.beginPath();
          ctx.moveTo(gx[a0 + 1] + 0.006, gv[a0 + 1]);
          for (let r = 2; r <= M; r++) ctx.lineTo(gx[a0 + r] + 0.007, gv[a0 + r]);
          ctx.strokeStyle = rgba(L.c2, 0.24 + 0.2 * kAt); ctx.lineWidth = 0.0038; ctx.stroke();
        }
      }
    }

    // ---- clip overlays: bounce light, horizon wrap, rim ----
    ctx.save();
    skirtPath(true);
    ctx.clip();
    // warm bounce from wet sand on lower skirt
    const bng = ctx.createLinearGradient(0, 0.47, 0, 0.28);
    bng.addColorStop(0, rgba(L.bnc, 0));
    bng.addColorStop(0.75, rgba(L.bnc, 0.20));
    bng.addColorStop(1, rgba(L.bnc, 0.34));
    ctx.fillStyle = bng;
    ctx.fillRect(-0.25, 0.27, 0.52, 0.21);
    // belt cast shadow at top
    const tsg = ctx.createLinearGradient(0, 0.612, 0, 0.566);
    tsg.addColorStop(0, rgba(L.c0, 0.62));
    tsg.addColorStop(1, rgba(L.c0, 0));
    ctx.fillStyle = tsg;
    ctx.fillRect(-0.15, 0.565, 0.30, 0.05);
    ctx.restore();

    // ---- vent (centre back opening) ----
    hemAt(0, tmp2b);
    const cxh = tmp2b[0], cvh = tmp2b[1];
    const vtx = 0.002 + lat * 0.004, vtv = 0.462;
    const gap = 0.008 + 0.0085 * clamp(W - 0.35, 0, 1.2) + 0.003 * Math.sin(3.1 * t + 0.4) * clamp(W, 0.3, 1.5);
    ctx.beginPath();
    ctx.moveTo(vtx, vtv);
    ctx.bezierCurveTo(vtx + (cxh - gap * 0.5 - vtx) * 0.35, lerp(vtv, cvh, 0.42), cxh - gap * 0.5 - 0.002, lerp(vtv, cvh, 0.76), cxh - gap * 0.5, cvh + 0.004);
    ctx.lineTo(cxh + gap * 0.5, cvh + 0.004);
    ctx.bezierCurveTo(cxh + gap * 0.5 + 0.002, lerp(vtv, cvh, 0.76), vtx + (cxh + gap * 0.5 - vtx) * 0.35, lerp(vtv, cvh, 0.42), vtx, vtv);
    ctx.closePath();
    const vg = ctx.createLinearGradient(0, vtv, 0, cvh);
    vg.addColorStop(0, rgb(mixTo(C, L.c0, [0, 0, 0], 0.45)));
    vg.addColorStop(1, rgb(mixTo(C, L.c0, L.tr0, 0.4)));
    ctx.fillStyle = vg;
    ctx.fill();
    // overlapping panel lip (right edge of vent)
    ctx.beginPath();
    ctx.moveTo(vtx + 0.001, vtv - 0.004);
    ctx.bezierCurveTo(vtx + (cxh + gap * 0.5 - vtx) * 0.30 + 0.002, lerp(vtv, cvh, 0.40), cxh + gap * 0.5 + 0.006, lerp(vtv, cvh, 0.74), cxh + gap * 0.5 + 0.004, cvh + 0.006);
    ctx.strokeStyle = rgba(mixTo(C, L.c2, L.c3, 0.55 + 0.25 * keyI), 0.75); ctx.lineWidth = 0.0052; ctx.stroke();
    if (detail >= 1) {
      ctx.beginPath();
      ctx.moveTo(vtx - 0.001, vtv - 0.004);
      ctx.bezierCurveTo(vtx + (cxh - gap * 0.5 - vtx) * 0.30 - 0.002, lerp(vtv, cvh, 0.40), cxh - gap * 0.5 - 0.005, lerp(vtv, cvh, 0.74), cxh - gap * 0.5 - 0.003, cvh + 0.005);
      ctx.strokeStyle = rgba(L.c2, 0.42); ctx.lineWidth = 0.0036; ctx.stroke();
      // centre seam from belt to vent top
      ctx.beginPath();
      ctx.moveTo(0.001, 0.600); ctx.quadraticCurveTo(0.004, 0.53, vtx, vtv);
      ctx.strokeStyle = rgba(L.c0, 0.5); ctx.lineWidth = 0.0042; ctx.stroke();
    }

    // ---- hem band (fabric thickness) ----
    const NS = 24;
    const hp = hemPath;
    hemAt(-1, tmp2b); hp[0] = tmp2b[0]; hp[1] = tmp2b[1];
    for (let j = 1; j <= NS; j++) {
      hemAt(-1 + 2 * j / NS, tmp2b);
      hp[j * 2] = tmp2b[0]; hp[j * 2 + 1] = tmp2b[1];
    }
    // polygon with thickness
    ctx.beginPath();
    ctx.moveTo(hp[0], hp[1]);
    for (let j = 1; j <= NS; j++) ctx.lineTo(hp[j * 2], hp[j * 2 + 1]);
    for (let j = NS; j >= 0; j--) {
      const s = -1 + 2 * j / NS;
      const th = 0.0105 + 0.0025 * Math.sin(s * 4.0 + 0.5 * Math.sin(t * 1.3)) + 0.002 * clamp(W - 0.6, 0, 1);
      ctx.lineTo(hp[j * 2] + 0.0008, hp[j * 2 + 1] - th);
    }
    ctx.closePath();
    const hg = ctx.createLinearGradient(-0.14, 0, 0.24, 0);
    hg.addColorStop(0, rgb(mixTo(C, L.c0, L.c1, 0.35)));
    hg.addColorStop(0.45, rgb(mixTo(C, L.c1, L.c2, 0.45)));
    hg.addColorStop(0.8, rgb(mixTo(C, L.c2, L.c3, 0.65 + 0.15 * keyI)));
    hg.addColorStop(1, rgb(mixTo(C, L.c3, L.rim1, 0.45 * keyI)));
    ctx.fillStyle = hg;
    ctx.fill();
    // hem upper seam (dark) + lower rim highlight on sun side
    ctx.beginPath();
    ctx.moveTo(hp[0], hp[1]);
    for (let j = 1; j <= NS; j++) ctx.lineTo(hp[j * 2], hp[j * 2 + 1]);
    ctx.strokeStyle = rgba(L.c0, 0.5); ctx.lineWidth = 0.0038; ctx.stroke();
    if (!refl) {
      ctx.beginPath();
      let started = false;
      for (let j = 0; j <= NS; j++) {
        const s = -1 + 2 * j / NS;
        if (s < 0.05) continue;
        const th = 0.0105 + 0.0025 * Math.sin(s * 4.0 + 0.5 * Math.sin(t * 1.3)) + 0.002 * clamp(W - 0.6, 0, 1);
        const x = hp[j * 2], y = hp[j * 2 + 1] - th;
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(L.rim1, 0.78 * keyI); ctx.lineWidth = 0.0044; ctx.stroke();
    }

    // ---- right-edge rim light ----
    const base = n * (M + 1);
    ctx.save();
    skirtPath(true);
    ctx.clip();
    const wx0 = gx[base], wv0 = gv[base];
    const rg = ctx.createLinearGradient(wx0 - 0.075, 0, wx0 + 0.012, 0);
    rg.addColorStop(0, rgba(L.rim2, 0));
    rg.addColorStop(0.6, rgba(L.rim2, 0.26 * keyI));
    rg.addColorStop(1, rgba(L.rim1, 0.62 * keyI));
    ctx.fillStyle = rg;
    ctx.fillRect(wx0 - 0.085, 0.24, 0.14, 0.42);
    ctx.restore();
    // crisp edge stroke along right contour
    ctx.beginPath();
    ctx.moveTo(gx[base], gv[base]);
    for (let r = 1; r <= M; r++) ctx.lineTo(gx[base + r], gv[base + r]);
    ctx.strokeStyle = rgba(L.rim1, 0.86 * keyI); ctx.lineWidth = 0.0052; ctx.stroke();
    if (!refl) {
      ctx.strokeStyle = rgba(L.rim2, 0.28 * keyI); ctx.lineWidth = 0.016; ctx.stroke();
    }
  }

  // ---- belt ----
  function drawBelt(ctx, L, detail, refl, keyI, keyAt) {
    // belt band
    ctx.beginPath();
    ctx.moveTo(-0.103, 0.629);
    ctx.quadraticCurveTo(0.0, 0.624, 0.103, 0.629);
    ctx.lineTo(0.102, 0.597);
    ctx.quadraticCurveTo(0.0, 0.592, -0.102, 0.597);
    ctx.closePath();
    const bg = ctx.createLinearGradient(-0.105, 0, 0.105, 0);
    bg.addColorStop(0, rgb(L.c0));
    bg.addColorStop(0.45, rgb(mixTo(C, L.c0, L.c1, 0.75)));
    bg.addColorStop(0.82, rgb(mixTo(C, L.c1, L.c2, 0.62)));
    bg.addColorStop(1, rgb(mixTo(C, L.c2, L.c3, 0.42 + 0.2 * keyI)));
    ctx.fillStyle = bg;
    ctx.fill();
    // top edge sheen & bottom shadow
    ctx.beginPath();
    ctx.moveTo(-0.100, 0.624); ctx.quadraticCurveTo(0.0, 0.619, 0.100, 0.624);
    ctx.strokeStyle = rgba(L.c2, 0.48 + 0.15 * keyI); ctx.lineWidth = 0.004; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-0.102, 0.598); ctx.quadraticCurveTo(0.0, 0.593, 0.102, 0.598);
    ctx.strokeStyle = rgba(L.c0, 0.72); ctx.lineWidth = 0.0055; ctx.stroke();
    // belt loops / keepers
    if (detail >= 1) {
      for (let s = -1; s <= 1; s += 2) {
        const kx = s * 0.044;
        ctx.fillStyle = rgb(mixTo(C, L.c1, L.c2, s > 0 ? 0.65 : 0.35));
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(kx - 0.0075, 0.5925, 0.015, 0.042, 0.003) : ctx.rect(kx - 0.0075, 0.5925, 0.015, 0.042);
        ctx.fill();
        ctx.strokeStyle = rgba(L.c0, 0.62); ctx.lineWidth = 0.0032; ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(kx + 0.0035, 0.633); ctx.lineTo(kx + 0.0035, 0.594);
        ctx.strokeStyle = rgba(L.c3, 0.35 + 0.3 * keyI); ctx.lineWidth = 0.0028; ctx.stroke();
      }
    }
  }

  // ---- sleeves ----
  function drawSleeve(ctx, L, side, detail, refl, keyI, keyAt) {
    const t = P.t, W = P.W, lat = P.lat;
    // cuff sway (tiny, body stays calm)
    const sw = (0.0022 * W * Math.sin(3.6 * t + (side > 0 ? 0.8 : 2.1)) + 0.0013 * W * Math.sin(7.7 * t + (side > 0 ? 0.0 : 1.0)))
      + 0.0045 * (lat - 0.85) * (0.75 + 0.25 * side);
    const s = side;
    // A little ease at the elbows. Hands rest inside the side pockets.
    ctx.save();
    const drape = s > 0 ? .906 : .861;
    ctx.transform(1.46,0,s*.087,drape,-s*(.054+.087*.836),.836*(1-drape));
    const cuffDx = sw;
    ctx.beginPath();
    if (s > 0) {
      ctx.moveTo(0.104, 0.836);
      ctx.bezierCurveTo(0.118, 0.838, 0.135, 0.827, 0.143, 0.806);
      ctx.bezierCurveTo(0.150, 0.786, 0.148, 0.757, 0.150, 0.725);
      ctx.bezierCurveTo(0.152, 0.694, 0.154, 0.668, 0.150, 0.646);
      ctx.bezierCurveTo(0.147, 0.616, 0.143, 0.580, 0.138 + cuffDx * 0.5, 0.546);
      ctx.bezierCurveTo(0.136 + cuffDx * 0.85, 0.530, 0.134 + cuffDx, 0.514, 0.131 + cuffDx, 0.505);
      ctx.bezierCurveTo(0.123 + cuffDx, 0.497, 0.113 + cuffDx, 0.500, 0.107 + cuffDx, 0.509);
      ctx.bezierCurveTo(0.107 + cuffDx * 0.6, 0.540, 0.109, 0.586, 0.112, 0.630);
      ctx.bezierCurveTo(0.114, 0.666, 0.114, 0.702, 0.116, 0.736);
      ctx.bezierCurveTo(0.117, 0.772, 0.114, 0.808, 0.104, 0.836);
    } else {
      ctx.moveTo(-0.100, 0.835);
      ctx.bezierCurveTo(-0.114, 0.837, -0.130, 0.826, -0.138, 0.805);
      ctx.bezierCurveTo(-0.144, 0.785, -0.142, 0.756, -0.143, 0.724);
      ctx.bezierCurveTo(-0.145, 0.693, -0.147, 0.667, -0.143, 0.645);
      ctx.bezierCurveTo(-0.140, 0.616, -0.136, 0.580, -0.131 + cuffDx * 0.5, 0.547);
      ctx.bezierCurveTo(-0.129 + cuffDx * 0.85, 0.531, -0.127 + cuffDx, 0.516, -0.124 + cuffDx, 0.507);
      ctx.bezierCurveTo(-0.116 + cuffDx, 0.499, -0.106 + cuffDx, 0.502, -0.100 + cuffDx, 0.511);
      ctx.bezierCurveTo(-0.100 + cuffDx * 0.6, 0.542, -0.102, 0.588, -0.105, 0.631);
      ctx.bezierCurveTo(-0.107, 0.666, -0.107, 0.702, -0.109, 0.736);
      ctx.bezierCurveTo(-0.110, 0.772, -0.108, 0.808, -0.100, 0.835);
    }
    ctx.closePath();

    // fill gradient inner -> outer
    const xIn = s > 0 ? 0.104 : -0.098, xOut = s > 0 ? 0.153 : -0.148;
    const g = ctx.createLinearGradient(xIn, 0.70, xOut, 0.72);
    if (s > 0) {
      g.addColorStop(0, rgb(mixTo(C, L.c0, L.c1, 0.82)));
      g.addColorStop(0.42, rgb(L.c1));
      g.addColorStop(0.78, rgb(mixTo(C, L.c1, L.c2, 0.68)));
      g.addColorStop(1, rgb(mixTo(C, L.c2, L.c3, 0.42 + 0.22 * keyI)));
    } else {
      g.addColorStop(0, rgb(L.c0));
      g.addColorStop(0.5, rgb(mixTo(C, L.c0, L.c1, 0.85)));
      g.addColorStop(0.85, rgb(mixTo(C, L.c1, L.c2, 0.42)));
      g.addColorStop(1, rgb(mixTo(C, L.c1, L.c2, 0.58)));
    }
    ctx.fillStyle = g;
    ctx.fill();

    ctx.save();
    ctx.clip();
    // vertical shading: shoulder top light, lower forearm dark then bounce
    const vg = ctx.createLinearGradient(0, 0.84, 0, 0.50);
    vg.addColorStop(0, rgba(L.c2, 0.24));
    vg.addColorStop(0.28, rgba(L.c2, 0.02));
    vg.addColorStop(0.72, rgba(L.c0, 0.26));
    vg.addColorStop(1, rgba(L.c0, 0.10));
    ctx.fillStyle = vg;
    ctx.fillRect(-0.17, 0.48, 0.34, 0.38);

    ctx.lineCap = 'round';
    if (detail >= 1) {
      // elbow creases
      const ex = s > 0 ? 0.150 : -0.143, dir = -s;
      for (let k = 0; k < 3; k++) {
        const vy = 0.668 - k * 0.024;
        ctx.beginPath();
        ctx.moveTo(ex - s * 0.004, vy + 0.010);
        ctx.quadraticCurveTo(ex + dir * 0.022, vy - 0.010 - k * 0.003, ex + dir * 0.044, vy - 0.022 + k * 0.006);
        ctx.strokeStyle = rgba(L.c0, 0.46 - k * 0.08); ctx.lineWidth = 0.008; ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(ex - s * 0.002, vy + 0.019);
        ctx.quadraticCurveTo(ex + dir * 0.022, vy + 0.000 - k * 0.003, ex + dir * 0.040, vy - 0.012 + k * 0.006);
        ctx.strokeStyle = rgba(s > 0 ? L.c3 : L.c2, s > 0 ? 0.34 + 0.2 * keyI : 0.18); ctx.lineWidth = 0.0045; ctx.stroke();
      }
      // upper arm drape crease
      ctx.beginPath();
      ctx.moveTo(s * 0.128 - 0.004, 0.762);
      ctx.quadraticCurveTo(s * 0.126 + dir * 0.012, 0.716, s * 0.124 + dir * 0.022, 0.686);
      ctx.strokeStyle = rgba(L.c0, 0.32); ctx.lineWidth = 0.0065; ctx.stroke();
      // cuff strap
      const cy = 0.522;
      ctx.beginPath();
      ctx.moveTo(s * 0.128 + dir * 0.012 + cuffDx, cy);
      ctx.quadraticCurveTo(s * 0.118 + cuffDx, cy - 0.004, s * 0.103 + dir * 0.002 + cuffDx, cy + 0.002);
      ctx.strokeStyle = rgba(L.c0, 0.58); ctx.lineWidth = 0.0055; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 0.127 + dir * 0.012 + cuffDx, cy + 0.006);
      ctx.quadraticCurveTo(s * 0.117 + cuffDx, cy + 0.002, s * 0.102 + dir * 0.002 + cuffDx, cy + 0.008);
      ctx.strokeStyle = rgba(s > 0 ? L.c3 : L.c2, s > 0 ? 0.42 + 0.2 * keyI : 0.2); ctx.lineWidth = 0.0038; ctx.stroke();
      // tiny strap tab on outer forearm
      ctx.fillStyle = rgba(s > 0 ? L.c2 : L.c1, 0.8);
      ctx.beginPath();
      ctx.ellipse(s * 0.138 + cuffDx * 0.7, 0.532, 0.0075, 0.0115, s * 0.15, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // rim light on outer edge
    if (s > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0.104, 0.836);
      ctx.bezierCurveTo(0.118, 0.838, 0.135, 0.827, 0.143, 0.806);
      ctx.bezierCurveTo(0.150, 0.786, 0.148, 0.757, 0.150, 0.725);
      ctx.bezierCurveTo(0.152, 0.694, 0.154, 0.668, 0.150, 0.646);
      ctx.bezierCurveTo(0.147, 0.616, 0.143, 0.580, 0.138 + cuffDx * 0.5, 0.546);
      ctx.bezierCurveTo(0.136 + cuffDx * 0.85, 0.530, 0.134 + cuffDx, 0.514, 0.131 + cuffDx, 0.505);
      ctx.strokeStyle = rgba(L.rim2, 0.34 * keyI); ctx.lineWidth = 0.014; ctx.lineCap = 'round'; ctx.stroke();
      ctx.strokeStyle = rgba(L.rim1, 0.86 * keyI); ctx.lineWidth = 0.0052; ctx.stroke();
      if (!refl) {
        // hot spot along elbow/forearm
        ctx.beginPath();
        ctx.moveTo(0.151, 0.712);
        ctx.bezierCurveTo(0.153, 0.690, 0.154, 0.668, 0.150, 0.646);
        ctx.bezierCurveTo(0.147, 0.616, 0.143, 0.580, 0.140, 0.558);
        ctx.strokeStyle = rgba(L.rim1, 0.55 * keyI); ctx.lineWidth = 0.011; ctx.stroke();
      }
      ctx.restore();
    } else {
      // faint cool rim on outer left edge
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-0.124, 0.826);
      ctx.bezierCurveTo(-0.134, 0.816, -0.139, 0.800, -0.140, 0.780);
      ctx.strokeStyle = rgba(L.rimC, 0.5); ctx.lineWidth = 0.0042; ctx.lineCap = 'round'; ctx.stroke();
      ctx.restore();
    }
    // shoulder/sleeve-head seam
    if (detail >= 1) {
      ctx.beginPath();
      ctx.moveTo(s * 0.102, 0.829);
      ctx.bezierCurveTo(s * 0.108, 0.806, s * 0.112, 0.778, s * 0.114, 0.750);
      ctx.strokeStyle = rgba(L.c0, 0.42); ctx.lineWidth = 0.0055; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 0.108, 0.828);
      ctx.bezierCurveTo(s * 0.114, 0.806, s * 0.118, 0.778, s * 0.120, 0.750);
      ctx.strokeStyle = rgba(s > 0 ? L.c3 : L.c2, s > 0 ? 0.30 : 0.14); ctx.lineWidth = 0.0035; ctx.stroke();
    }
    // pocket shadow where hand enters (cuff bottom tucked toward coat)
    ctx.fillStyle = rgba(mixTo(C, L.c0, [0, 0, 0], 0.4), 0.7);
    ctx.beginPath();
    ctx.moveTo(s * 0.100 + cuffDx, 0.512);
    ctx.quadraticCurveTo(s * 0.112 + cuffDx, 0.494, s * 0.130 + cuffDx, 0.505);
    ctx.quadraticCurveTo(s * 0.118 + cuffDx, 0.512, s * 0.108 + cuffDx, 0.514);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ---- neck / collar / head / hair ----
  function drawHead(ctx, L, detail, refl, keyI, keyAt) {
    const t = P.t, W = P.W, lat = P.lat;

    // neck
    const ng = ctx.createLinearGradient(-0.032, 0, 0.032, 0);
    ng.addColorStop(0, rgb(L.sk0));
    ng.addColorStop(0.45, rgb(L.sk1));
    ng.addColorStop(0.82, rgb(mixTo(C, L.sk1, L.sk2, 0.7)));
    ng.addColorStop(1, rgb(mixTo(C, L.sk2, L.rim1, 0.35 * keyI)));
    ctx.fillStyle = ng;
    ctx.beginPath();
    ctx.moveTo(-0.030, 0.862);
    ctx.lineTo(-0.031, 0.900);
    ctx.quadraticCurveTo(0, 0.912, 0.031, 0.900);
    ctx.lineTo(0.030, 0.862);
    ctx.quadraticCurveTo(0, 0.872, -0.030, 0.862);
    ctx.closePath();
    ctx.fill();
    // nape shadow
    const ns = ctx.createLinearGradient(0, 0.906, 0, 0.885);
    ns.addColorStop(0, rgba(L.hr0, 0.6));
    ns.addColorStop(1, rgba(L.hr0, 0));
    ctx.fillStyle = ns;
    ctx.fillRect(-0.032, 0.884, 0.064, 0.024);

    // collar (raised, wind lifts tips slightly)
    const liftR = 0.0022 * W + 0.0016 * W * Math.sin(4.2 * t + 0.5) + 0.0025 * (lat - 0.9);
    const liftL = 0.0014 * W + 0.0012 * W * Math.sin(3.8 * t + 1.9) + 0.0015 * (lat - 0.9);
    ctx.beginPath();
    ctx.moveTo(-0.064, 0.843);
    ctx.bezierCurveTo(-0.066 + liftL, 0.860, -0.068 + liftL, 0.873, -0.066 + liftL, 0.886 + liftL * 0.6);
    ctx.bezierCurveTo(-0.050 + liftL * 0.7, 0.880, -0.026, 0.877, 0.000, 0.874);
    ctx.bezierCurveTo(0.026, 0.877, 0.050 + liftR * 0.7, 0.880, 0.066 + liftR, 0.886 + liftR * 0.6);
    ctx.bezierCurveTo(0.068 + liftR, 0.873, 0.066 + liftR, 0.860, 0.064, 0.843);
    ctx.bezierCurveTo(0.040, 0.851, 0.020, 0.855, 0.000, 0.856);
    ctx.bezierCurveTo(-0.020, 0.855, -0.040, 0.851, -0.064, 0.843);
    ctx.closePath();
    const cg = ctx.createLinearGradient(-0.070, 0.86, 0.072, 0.87);
    cg.addColorStop(0, rgb(L.c0));
    cg.addColorStop(0.45, rgb(mixTo(C, L.c0, L.c1, 0.85)));
    cg.addColorStop(0.82, rgb(mixTo(C, L.c1, L.c2, 0.62)));
    cg.addColorStop(1, rgb(mixTo(C, L.c2, L.c3, 0.48 + 0.2 * keyI)));
    ctx.fillStyle = cg;
    ctx.fill();
    // collar fold line & top rim
    ctx.beginPath();
    ctx.moveTo(-0.058 + liftL * 0.8, 0.862 + liftL * 0.3);
    ctx.quadraticCurveTo(0, 0.860, 0.058 + liftR * 0.8, 0.862 + liftR * 0.3);
    ctx.strokeStyle = rgba(L.c0, 0.42); ctx.lineWidth = 0.0042; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-0.008, 0.8755);
    ctx.bezierCurveTo(0.026, 0.8775, 0.050 + liftR * 0.7, 0.8805, 0.066 + liftR, 0.887 + liftR * 0.6);
    ctx.strokeStyle = rgba(L.rim1, 0.82 * keyI); ctx.lineWidth = 0.0048; ctx.lineCap = 'round'; ctx.stroke();
    if (!refl) {
      ctx.beginPath();
      ctx.moveTo(-0.064 + liftL, 0.885 + liftL * 0.6);
      ctx.bezierCurveTo(-0.050 + liftL * 0.7, 0.880, -0.026, 0.8775, -0.006, 0.875);
      ctx.strokeStyle = rgba(L.rimC, 0.5); ctx.lineWidth = 0.0038; ctx.stroke();
    }

    // ears
    for (let s = -1; s <= 1; s += 2) {
      const ex = s * 0.052, ev = 0.933;
      ctx.beginPath();
      ctx.moveTo(s * 0.046, 0.947);
      ctx.bezierCurveTo(s * 0.057, 0.951, s * 0.065, 0.944, s * 0.063, 0.933);
      ctx.bezierCurveTo(s * 0.061, 0.921, s * 0.055, 0.913, s * 0.046, 0.913);
      ctx.closePath();
      const eg = ctx.createLinearGradient(s * 0.044, 0.94, s * 0.066, 0.92);
      if (s > 0) {
        eg.addColorStop(0, rgb(mixTo(C, L.sk0, L.sk1, 0.5)));
        eg.addColorStop(0.55, rgb(L.sk1));
        eg.addColorStop(1, rgb(mixTo(C, L.sk2, L.rim1, 0.55 * keyI)));
      } else {
        eg.addColorStop(0, rgb(mixTo(C, L.sk0, L.sk1, 0.35)));
        eg.addColorStop(1, rgb(L.sk0));
      }
      ctx.fillStyle = eg;
      ctx.fill();
      if (detail >= 1) {
        ctx.beginPath();
        ctx.moveTo(s * 0.052, 0.941);
        ctx.quadraticCurveTo(s * 0.058, 0.932, s * 0.052, 0.921);
        ctx.strokeStyle = rgba(L.sk0, 0.6); ctx.lineWidth = 0.0038; ctx.stroke();
      }
      if (s > 0) {
        ctx.beginPath();
        ctx.moveTo(0.055, 0.947);
        ctx.bezierCurveTo(0.060, 0.947, 0.0645, 0.942, 0.0635, 0.933);
        ctx.bezierCurveTo(0.0625, 0.926, 0.060, 0.920, 0.056, 0.916);
        ctx.strokeStyle = rgba(L.rim1, 0.75 * keyI); ctx.lineWidth = 0.0042; ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(-0.055, 0.946);
        ctx.bezierCurveTo(-0.060, 0.945, -0.064, 0.940, -0.063, 0.932);
        ctx.strokeStyle = rgba(L.rimC, 0.5); ctx.lineWidth = 0.0036; ctx.stroke();
      }
    }

    // ---- hair base (short back-of-head, wind-lifted on the right) ----
    const hg = ctx.createLinearGradient(-0.046, 0.905, 0.058, 0.995);
    hg.addColorStop(0, rgb(L.hr0));
    hg.addColorStop(0.5, rgb(L.hr1));
    hg.addColorStop(0.82, rgb(mixTo(C, L.hr1, L.hr2, 0.72)));
    hg.addColorStop(1, rgb(mixTo(C, L.hr2, L.rim2, 0.35 * keyI)));
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(0.000, 0.8955);
    ctx.bezierCurveTo(-0.018, 0.896, -0.034, 0.902, -0.045, 0.914);
    ctx.bezierCurveTo(-0.053, 0.926, -0.055, 0.944, -0.0535, 0.960);
    ctx.bezierCurveTo(-0.052, 0.977, -0.040, 0.991, -0.022, 0.997);
    ctx.bezierCurveTo(-0.006, 1.001, 0.012, 1.000, 0.026, 0.996);
    ctx.bezierCurveTo(0.043, 0.990, 0.056, 0.976, 0.058, 0.958);
    ctx.bezierCurveTo(0.059, 0.942, 0.054, 0.926, 0.045, 0.913);
    ctx.bezierCurveTo(0.034, 0.902, 0.018, 0.896, 0.000, 0.8955);
    ctx.closePath();
    ctx.fill();

    // A single mass of hair catches the backlight before a few fine strands lift.
    ctx.beginPath();
    ctx.moveTo(-.052,.943);
    ctx.bezierCurveTo(-.064,.983,-.039,1.007,-.016,1.009);
    ctx.bezierCurveTo(-.003,1.016,.032,1.005,.043,.993);
    ctx.quadraticCurveTo(.058,.984,.055,.952);
    ctx.closePath();
    ctx.fill();
    if (!refl) {
      ctx.beginPath();
      ctx.moveTo(.014,1.006);
      ctx.quadraticCurveTo(.046,1.003,.056,.967);
      ctx.strokeStyle=rgba(L.rim2,.61*keyI);
      ctx.lineWidth=.0026;
      ctx.stroke();
    }
    // hair locks (multi-point wind oscillators)
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < NL; j++) {
        const sp = LOCK_SPEC[j];
        const isRim = sp[12] > 0;
        if (pass === 0 && isRim) continue;
        if (pass === 1 && !isRim) continue;
        if (refl && pass === 0 && j % 2 === 1) continue;
        drawLock(ctx, L, sp, j, refl, keyI, lat);
      }
    }

    // faint cool rim on left crown
    if (!refl) {
      ctx.beginPath();
      ctx.moveTo(-0.020, 0.996);
      ctx.bezierCurveTo(-0.036, 0.990, -0.048, 0.977, -0.052, 0.962);
      ctx.strokeStyle = rgba(L.rimC, 0.48); ctx.lineWidth = 0.0038; ctx.lineCap = 'round'; ctx.stroke();
    }
  }

  function drawLock(ctx, L, sp, j, refl, keyI, lat) {
    const rx = sp[0], rv = sp[1];
    const W_eff = Math.abs(P.lat) > 0.15 ? P.lat : 0;
    const a = sp[2] * PI / 180 - sp[6] * W_eff + lkA[j];
    const len = sp[3] * (j < 4 ? .55 : .45), w = sp[4] * 1.26, bend = sp[5] * (1 + 0.35 * clamp(Math.abs(P.lat), 0, 1.5));
    const ca = Math.cos(a), sa = Math.sin(a);
    const aTip = a + bend;
    const ct = Math.cos(aTip), st = Math.sin(aTip);
    const tipX = rx + len * ct, tipY = rv + len * st;
    const aMid = a + bend * 0.32, cm = Math.cos(aMid), sm = Math.sin(aMid);
    const midX = rx + len * 0.55 * cm, midY = rv + len * 0.55 * sm;
    const nx = -sa, ny = ca;
    // base colour
    const shade = sp[13];
    const isRim = sp[12] > 0;
    if (isRim) {
      mix3To(C3, L.hr1, L.hr2, 0.55 + 0.35 * shade, L.rim2, 0.14 + 0.16 * keyI * shade);
    } else {
      mixTo(C3, L.hr0, L.hr1, 0.35 + 0.4 * shade);
    }
    ctx.fillStyle = rgb(C3);
    ctx.beginPath();
    ctx.moveTo(rx + nx * w * 0.5, rv + ny * w * 0.5);
    // one side to tip
    ctx.quadraticCurveTo(midX + nx * w * 0.42 + (cm - ca) * len * 0.06, midY + ny * w * 0.42 + (sm - sa) * len * 0.06, tipX, tipY);
    // other side back to root
    ctx.quadraticCurveTo(midX - nx * w * 0.42, midY - ny * w * 0.42, rx - nx * w * 0.5, rv - ny * w * 0.5);
    ctx.quadraticCurveTo(rx - ca * w * 0.5, rv - sa * w * 0.5, rx + nx * w * 0.5, rv + ny * w * 0.5);
    ctx.closePath();
    ctx.fill();

    if (!refl || isRim) {
      // inner rim-lit strand
      const hx = rx + nx * w * 0.28, hy = rv + ny * w * 0.28;
      ctx.beginPath();
      ctx.moveTo(hx + ca * len * 0.12, hy + sa * len * 0.12);
      ctx.quadraticCurveTo(midX + nx * w * 0.30, midY + ny * w * 0.30, tipX, tipY);
      ctx.strokeStyle = rgba(isRim ? mixTo(C2, L.hr2, L.rim1, 0.45 + 0.4 * keyI) : mixTo(C2, L.hr1, L.hr2, 0.5), isRim ? 0.38 : 0.31);
      ctx.lineWidth = isRim ? 0.0038 : 0.0032;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    // flyaway strand
    if (!refl || isRim) {
      const fb = bend + (isRim ? 0.16 : -0.10);
      const fx2 = Math.cos(a + fb), fy2 = Math.sin(a + fb);
      const fl = len * (isRim ? 1.22 : 1.10);
      ctx.beginPath();
      ctx.moveTo(midX, midY);
      ctx.quadraticCurveTo(midX * 0.55 + tipX * 0.45 + ct * len * 0.06, midY * 0.55 + tipY * 0.45 + st * len * 0.06, rx + fl * fx2 * 0.98 + (midX - rx) * 0.18, rv + fl * fy2 * 0.98 + (midY - rv) * 0.18);
      ctx.strokeStyle = rgba(isRim ? mixTo(C2, L.hr2, L.rim1, 0.55 + 0.35 * keyI) : L.hr1, isRim ? 0.42 + 0.12 * keyI : 0.35);
      ctx.lineWidth = 0.0024;
      ctx.stroke();
    }
  }

  // -----------------------------------------------------------------------
  // Seabirds — rear/underside silhouettes with articulated inner/outer wings
  // -----------------------------------------------------------------------
  function drawBirds(ctx, L, rect, h, w, t, dt, still, hi, keyI) {
    const vis = L.birdA;
    if (vis <= 0.015) return;
    let horY = rect.y + rect.h * 0.548;
    horY = clamp(horY, h * 0.50, h * 0.62);
    const gust = P.gust;
    const nBirds = hi ? BIRD_DEFS.length : 4;
    ctx.save();
    for (let bi = 0; bi < nBirds; bi++) {
      const B = BIRD_DEFS[bi];
      // slow soaring circuit + gentle bob in canvas space, kept in the low sky band
      const bx = w * B.bx + w * B.ax * Math.sin(B.wx * t + B.px);
      let by = horY - h * (B.by + 0.006 * gust) + h * B.ay * Math.sin(B.wy * t + B.py);
      const minY = h * 0.17, maxY = horY - h * 0.032;
      if (by > maxY) by = maxY - (by - maxY) * 0.25;
      if (by < minY) by = minY;
      const span = h * B.size * (1 + 0.25 * gust);
      const dirsign = Math.cos(B.wx * t + B.px) >= 0 ? 1 : -1;

      // flap / glide envelope
      const cyc = ((t + B.foff) % B.per + B.per) % B.per;
      let env = smooth(0.0, 0.4, cyc) * (1 - smooth(B.fl, B.fl + 0.5, cyc));
      env = Math.max(env, 0.82 * gust);
      const ph = B.freq * t + B.px * 1.3;
      const bank = B.bank * Math.sin(B.bf * t + B.py) + 0.10 * Math.sin(0.11 * t + B.px);
      const alpha = clamp(vis * B.base, 0, 1);
      if (alpha < 0.02) continue;

      const col0 = L.bird0, col1 = L.bird1;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(bank * 0.16 + 0.05 * Math.sin(0.4 * t + B.py));
      ctx.scale(span, span);
      ctx.globalAlpha = alpha;

      const dih = B.dih + 0.05 * Math.sin(0.33 * t + B.py);
      const thInBase = dih + env * 0.58 * Math.sin(ph);
      const bodyBob = -0.012 * env * Math.sin(ph + 0.5);
      // tail, body (drawn after wings)
      const wingDraw = (side) => {
        const bankL = side > 0 ? -bank * 0.36 : bank * 0.36;
        const thIn = thInBase + bankL + (side > 0 ? 0.03 : -0.02) * Math.sin(0.5 * t + B.px);
        const thOut = thIn - env * 0.52 * Math.cos(ph - 0.15 * side) - 0.27 + 0.08 * Math.sin(0.45 * t + B.px + side);
        // shoulder, wrist, tip
        const sx = side * 0.030, sy = -0.008;
        const L1 = 0.195, L2 = 0.305;
        const wx = sx + side * L1 * Math.cos(thIn), wy = sy - L1 * Math.sin(thIn);
        const tx = wx + side * L2 * Math.cos(thOut), ty = wy - L2 * Math.sin(thOut);
        // leading edge (smooth quadratic chain) sampled at 9 points
        const NS = 8;
        const lex = [], ley = [], chord = [];
        for (let k = 0; k <= NS; k++) {
          const u = k / NS;
          let px, py, ang;
          if (u <= 0.39) {
            const q = u / 0.39;
            px = sx + (wx - sx) * q; py = sy + (wy - sy) * q;
            // bow leading edge slightly forward
            px += side * 0.012 * Math.sin(q * PI); py -= 0.008 * Math.sin(q * PI) * Math.cos(thIn);
            ang = thIn * (1 - q * 0.4) + thOut * (q * 0.4);
          } else {
            const q = (u - 0.39) / 0.61;
            px = wx + (tx - wx) * q; py = wy + (ty - wy) * q;
            const bow = 0.55 * q * (1 - q);
            px += side * 0.020 * bow * Math.cos(thOut + 0.5); py -= 0.022 * bow * Math.sin(thOut + 0.4) * (1 - env * 0.3);
            ang = thOut + (thIn - thOut) * (1 - q) * 0.25;
          }
          // chord profile: root .075, wrist .092, mid outer .058, tip .004
          let ch;
          if (u < 0.39) ch = lerp(0.070, 0.094, smooth(0, 0.39, u));
          else ch = lerp(0.094, 0.004, Math.pow((u - 0.39) / 0.61, 1.25));
          // trailing edge extends "down/back": perpendicular-ish to leading edge, mostly +y
          lex.push(px); ley.push(py); chord.push(ch);
          ang += 0;
        }
        ctx.beginPath();
        ctx.moveTo(lex[0], ley[0]);
        for (let k = 1; k <= NS; k++) ctx.lineTo(lex[k], ley[k]);
        // trailing edge back to root: offset down (+y) and slightly toward body
        for (let k = NS; k >= 0; k--) {
          const u = k / NS;
          // sweep the trailing edge inward near the tip, fuller near wrist
          const ox = -side * chord[k] * (0.18 + 0.30 * u * u);
          const oy = chord[k] * (0.96 - 0.18 * u);
          ctx.lineTo(lex[k] + ox, ley[k] + oy);
        }
        ctx.closePath();
        const wg = ctx.createLinearGradient(sx, sy, tx, ty);
        wg.addColorStop(0, rgb(col0));
        wg.addColorStop(0.62, rgb(col0));
        wg.addColorStop(1, rgb(mixTo(C2, col0, col1, 0.42 + (side > 0 ? 0.22 : 0.05) * keyI)));
        ctx.fillStyle = wg;
        ctx.fill();
        // leading edge rim light (thin, stronger on sun/right side)
        ctx.beginPath();
        ctx.moveTo(lex[0], ley[0]);
        for (let k = 1; k <= NS - 1; k++) ctx.lineTo(lex[k], ley[k]);
        ctx.strokeStyle = rgba(col1, (side > 0 ? 0.62 : 0.30) * (0.6 + 0.4 * keyI));
        ctx.lineWidth = 0.010;
        ctx.lineCap = 'round';
        ctx.stroke();
        // primary tip feathers hint for larger birds
        if (span > h * 0.033) {
          ctx.strokeStyle = rgba(col1, 0.36);
          ctx.lineWidth = 0.006;
          for (let f = 0; f < 3; f++) {
            const u = 0.80 + f * 0.055;
            const k = Math.round(u * NS);
            ctx.beginPath();
            ctx.moveTo(lex[k], ley[k]);
            ctx.lineTo(lex[k] - side * 0.012, ley[k] + chord[k] * 0.9);
            ctx.stroke();
          }
        }
      };
      // far wing, tail/body/head, near wing
      const nearSide = bank > 0 ? 1 : -1;
      wingDraw(-nearSide);
      // body
      ctx.fillStyle = rgb(col0);
      ctx.beginPath();
      ctx.ellipse(0, 0.012 + bodyBob, 0.040, 0.078, 0, 0, TAU);
      ctx.fill();
      // tail fan
      ctx.beginPath();
      ctx.moveTo(-0.030, 0.060 + bodyBob);
      ctx.lineTo(0.030, 0.060 + bodyBob);
      ctx.quadraticCurveTo(0.044, 0.130 + bodyBob, 0.030, 0.178 + bodyBob);
      ctx.quadraticCurveTo(0.0, 0.166 + bodyBob, 0.0, 0.190 + bodyBob);
      ctx.quadraticCurveTo(0.0, 0.166 + bodyBob, -0.030, 0.178 + bodyBob);
      ctx.quadraticCurveTo(-0.044, 0.130 + bodyBob, -0.030, 0.060 + bodyBob);
      ctx.closePath();
      ctx.fill();
      // head + short beak
      ctx.beginPath();
      ctx.ellipse(0, -0.068 + bodyBob, 0.026, 0.030, 0, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-0.010, -0.088 + bodyBob);
      ctx.lineTo(0.0, -0.128 + bodyBob);
      ctx.lineTo(0.010, -0.088 + bodyBob);
      ctx.closePath();
      ctx.fill();
      // body rim (right side)
      ctx.beginPath();
      ctx.ellipse(0, 0.012 + bodyBob, 0.040, 0.078, 0, -0.95, 0.75);
      ctx.strokeStyle = rgba(col1, 0.42 * keyI);
      ctx.lineWidth = 0.011;
      ctx.stroke();
      wingDraw(nearSide);
      ctx.restore();
    }
    ctx.restore();
  }

  // -----------------------------------------------------------------------
  function dispose() {
    if (off) { off.width = 1; off.height = 1; }
    off = null; octx = null; offW = 0; offH = 0; offS = 0;
  }

  return { draw, dispose };
}
