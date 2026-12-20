// Chapter 4 — 阳光正好的琴房 / 可能存在的读者
// Static native ES module. Draws one full canvas; no listeners, no timers, no image loading.
// All coordinates below are in the 1672x941 art space and are mapped through f.rect.

const AW = 1672, AH = 941;

// Visible glass panes of room.webp / dream.webp (slightly inset so room's window frames stay crisp).
// [x0,y0, x1,y1, ...] clockwise, art pixels.
const GLASS = [
  // top transom row (above the sloping transom beam)
  [354, -2, 424, -2, 424, 26, 354, 20],
  [437, -2, 544, -2, 544, 36, 437, 29],
  [562, -2, 677, -2, 677, 46, 562, 38],
  [685, -2, 783, -2, 783, 61, 685, 48],
  [808, -2, 864, -2, 864, 69, 808, 63],
  [874, -2, 928, -2, 928, 76, 874, 70],
  // fixed left column 1
  [355, 38, 424, 45, 424, 152, 355, 152],
  [356, 164, 424, 163, 424, 278, 356, 278],
  [356, 290, 424, 289, 424, 411, 356, 410],
  // fixed left column 2
  [436, 45, 542, 51, 542, 157, 436, 158],
  [436, 168, 542, 169, 542, 277, 436, 278],
  [436, 290, 542, 290, 542, 412, 436, 412],
  // left casement leaf
  [565, 70, 592, 83, 592, 156, 565, 154],
  [565, 166, 592, 169, 592, 279, 565, 281],
  [565, 293, 592, 292, 592, 400, 565, 402],
  // central open sash
  [608, 66, 736, 75, 742, 409, 608, 409],
  // right casement leaf
  [746, 99, 783, 83, 783, 169, 746, 185],
  [748, 205, 783, 188, 783, 272, 749, 288],
  [751, 303, 783, 286, 783, 396, 752, 400],
  // fixed right column 1
  [813, 92, 864, 97, 864, 183, 813, 180],
  [813, 194, 864, 195, 864, 287, 813, 286],
  [813, 299, 864, 299, 864, 412, 813, 412],
  // fixed right column 2
  [874, 100, 928, 104, 928, 191, 874, 188],
  [874, 200, 928, 202, 928, 291, 874, 289],
  [874, 302, 928, 302, 928, 412, 874, 412],
];

const WIN = { x0: 350, y0: 0, x1: 932, y1: 417 };
const DAPPLE_BOX = { x: 340, y: 470, w: 1300, h: 471 };
// Silhouette of the photographed gauze curtain; overlay folds stay inside it so no ghost hem or edge shows.
const CURTAIN_CLIP = [
  178, 0, 350, 0, 355, 150, 360, 290, 362, 400, 362, 505, 357, 620,
  353, 692, 332, 701, 300, 704, 268, 700, 232, 703, 198, 698, 170, 703,
  143, 696, 138, 648, 147, 572, 157, 486, 164, 386, 169, 276, 174, 148,
];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function killCanvas(c) { if (c) { c.width = 0; c.height = 0; } }

// ---------------------------------------------------------------- sprites / static layers

function makeGlowSprite() {
  const c = makeCanvas(128, 64), g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 32, 0, 64, 32, 64);
  gr.addColorStop(0, 'rgba(255,246,226,0.95)');
  gr.addColorStop(0.28, 'rgba(255,232,193,0.55)');
  gr.addColorStop(0.62, 'rgba(255,214,156,0.17)');
  gr.addColorStop(1, 'rgba(255,200,130,0)');
  g.save();
  g.translate(64, 32); g.scale(1, 0.5); g.translate(-64, -32);
  g.fillStyle = gr; g.fillRect(0, -32, 128, 128);
  g.restore();
  return c;
}

function makeMoteSprite() {
  const c = makeCanvas(48, 48), g = c.getContext('2d');
  const gr = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  gr.addColorStop(0, 'rgba(255,248,230,1)');
  gr.addColorStop(0.22, 'rgba(255,239,208,0.82)');
  gr.addColorStop(0.5, 'rgba(255,224,176,0.28)');
  gr.addColorStop(1, 'rgba(255,215,160,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 48, 48);
  return c;
}

// Restrained Tyndall shafts; rendered once at half resolution with a soft blur.
function makeBeamLayer() {
  const S = 0.5, c = makeCanvas(AW * S, AH * S), g = c.getContext('2d');
  g.setTransform(S, 0, 0, S, 0, 0);
  // diffused window bloom (kept low so the photo's own light remains in charge)
  let rg = g.createRadialGradient(690, 235, 20, 690, 235, 390);
  rg.addColorStop(0, 'rgba(255,239,212,0.16)');
  rg.addColorStop(0.45, 'rgba(255,231,196,0.07)');
  rg.addColorStop(1, 'rgba(255,224,180,0)');
  g.fillStyle = rg; g.fillRect(250, -80, 900, 760);

  g.filter = 'blur(9px)';
  const beam = (xN, yA, yB, len, shift, a) => {
    const xF = xN + shift, yA2 = yA + len, yB2 = yB + len;
    const gr = g.createLinearGradient(xN, (yA + yB) / 2, xF, (yA2 + yB2) / 2);
    gr.addColorStop(0, 'rgba(255,238,210,0)');
    gr.addColorStop(0.13, `rgba(255,240,214,${a * 0.85})`);
    gr.addColorStop(0.5, `rgba(255,229,190,${a * 0.58})`);
    gr.addColorStop(0.82, `rgba(255,220,176,${a * 0.2})`);
    gr.addColorStop(1, 'rgba(255,216,170,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(xN, yA); g.lineTo(xN, yB); g.lineTo(xF, yB2); g.lineTo(xF, yA2);
    g.closePath(); g.fill();
  };
  beam(617, 88, 258, 505, 168, 0.080);
  beam(676, 128, 332, 465, 152, 0.060);
  beam(628, 306, 402, 430, 150, 0.070);
  beam(816, 112, 356, 380, 108, 0.055);
  beam(884, 138, 388, 345, 97, 0.046);
  beam(447, 78, 364, 462, 146, 0.052);
  beam(366, 72, 350, 415, 122, 0.036);
  // fine dust-lit shafts inside the central opening
  beam(646, 150, 235, 430, 130, 0.030);
  beam(706, 235, 318, 408, 132, 0.026);
  g.filter = 'none';
  return c;
}

// Soft, slowly drifting leaf dapple (multiply layer); restrained so photo light still leads.
function makeDappleLayer() {
  const S = 0.5, c = makeCanvas(DAPPLE_BOX.w * S, DAPPLE_BOX.h * S), g = c.getContext('2d');
  g.setTransform(S, 0, 0, S, -DAPPLE_BOX.x * S, -DAPPLE_BOX.y * S);
  const r = rng(4197);
  const clusters = [
    [690, 735, 1.0, 11], [820, 820, 1.15, 12], [640, 890, 0.95, 9], [980, 885, 0.9, 10],
    [755, 640, 0.9, 8], [545, 600, 0.75, 7], [455, 560, 0.7, 6], [1070, 600, 0.9, 9],
    [1220, 640, 0.85, 8], [1360, 720, 0.8, 8], [1460, 800, 0.75, 7], [1160, 760, 0.8, 7],
    [900, 706, 0.7, 7], [1560, 560, 0.6, 6], [420, 780, 0.75, 7],
  ];
  g.filter = 'blur(5px)';
  g.fillStyle = 'rgba(48,32,18,0.62)';
  for (const [cx, cy, sc, n] of clusters) {
    for (let i = 0; i < n; i++) {
      const ang = r() * Math.PI * 2;
      const rad = Math.sqrt(r()) * 64 * sc;
      const x = cx + Math.cos(ang) * rad * 1.25, y = cy + Math.sin(ang) * rad * 0.62;
      const rot = r() * Math.PI, len = (17 + r() * 25) * sc, wid = (5.5 + r() * 7.5) * sc;
      g.save(); g.translate(x, y); g.rotate(rot);
      g.beginPath(); g.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }
  g.filter = 'none';
  // a faint sun-fleck layer in the same texture to give the dapple a living, shifting edge
  g.globalCompositeOperation = 'source-over';
  return c;
}

function makeSunFleckLayer() {
  const S = 0.5, c = makeCanvas(DAPPLE_BOX.w * S, DAPPLE_BOX.h * S), g = c.getContext('2d');
  g.setTransform(S, 0, 0, S, -DAPPLE_BOX.x * S, -DAPPLE_BOX.y * S);
  const r = rng(90210);
  const clusters = [[735, 760, 1.0, 9], [860, 845, 1.1, 9], [650, 845, 0.9, 7], [1010, 830, 0.8, 7], [1170, 640, 0.7, 6]];
  g.filter = 'blur(7px)';
  g.fillStyle = 'rgba(255,226,174,0.5)';
  for (const [cx, cy, sc, n] of clusters) {
    for (let i = 0; i < n; i++) {
      const ang = r() * Math.PI * 2, rad = Math.sqrt(r()) * 56 * sc;
      const x = cx + Math.cos(ang) * rad * 1.3, y = cy + Math.sin(ang) * rad * 0.6;
      const len = (15 + r() * 20) * sc, wid = (5 + r() * 6) * sc;
      g.save(); g.translate(x, y); g.rotate(r() * Math.PI);
      g.beginPath(); g.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }
  g.filter = 'none';
  return c;
}

// ---------------------------------------------------------------- curtain: multi-link cloth grid

const CUR = {
  C: 15, R: 11, topY: -10, height: 718,
  x0: 184, x1: 350,
};

function leftEdge(s) { return 184 - 34 * Math.pow(s, 1.35) + 5 * Math.sin(Math.PI * s); }
function rightEdge(s) { return 350 + 9 * Math.sin(Math.PI * s) - 2 * s; }

function initCurtain() {
  const { C, R, topY, height } = CUR;
  const N = C * R;
  const x = new Float32Array(N), y = new Float32Array(N), px = new Float32Array(N), py = new Float32Array(N);
  const ix = new Float32Array(N), iy = new Float32Array(N);
  const restV = new Float32Array(N), restH = new Float32Array(N), restD = new Float32Array(N * 2);
  const bias = new Float32Array(C), width = new Float32Array(C);
  for (let c = 0; c < C; c++) {
    const cn = c / (C - 1);
    bias[c] = Math.sin(c * 1.46 + 0.35) * 0.62 + Math.sin(c * 0.52 + 1.8) * 0.34;
    width[c] = 0.82 + 0.34 * (0.5 + 0.5 * Math.sin(c * 2.13 + 0.8));
    for (let r = 0; r < R; r++) {
      const s = r / (R - 1), i = c * R + r;
      const le = leftEdge(s), re = rightEdge(s);
      const base = lerp(le, re, cn) + 3.5 * Math.sin(s * 2.8 + cn * 0.6);
      const amp = 3.2 + 5.6 * Math.pow(s, 0.9);
      const fold = amp * (Math.sin(cn * 12.2 + 0.45 + s * 2.1) * 0.62 + Math.sin(cn * 23.0 + 1.2 - s * 1.2) * 0.38);
      const yy = topY + s * height + s * (2.5 * Math.sin(cn * 11.5 + 0.8) + 1.5 * Math.sin(cn * 22 + 0.2));
      x[i] = px[i] = ix[i] = base + fold;
      y[i] = py[i] = iy[i] = yy;
    }
  }
  for (let c = 0; c < C; c++) {
    for (let r = 0; r < R; r++) {
      const i = c * R + r;
      if (r < R - 1) { const j = i + 1; restV[i] = Math.hypot(ix[j] - ix[i], iy[j] - iy[i]); }
      if (c < C - 1) {
        const j = i + R;
        restH[i] = ix[j] - ix[i];
        if (r < R - 1) {
          restD[i * 2] = Math.hypot(ix[j + 1] - ix[i], iy[j + 1] - iy[i]);
          restD[i * 2 + 1] = Math.hypot(ix[j] - ix[i + 1], iy[j] - iy[i + 1]);
        }
      }
    }
  }
  return {
    C, R, x, y, px, py, ix, iy, restV, restH, restD, bias, width,
    time: 0, gust: 0.25, ready: false,
  };
}

function stepCurtain(sim, dt) {
  if (dt <= 0) return;
  const { C, R, x, y, px, py, ix, iy, restV, restH, restD } = sim;
  const sub = Math.min(4, Math.max(1, Math.ceil(dt / 0.0125)));
  const h = dt / sub;
  const h2 = h * h;
  for (let k = 0; k < sub; k++) {
    sim.time += h;
    const tm = sim.time;
    const kx = 5.4, ky = 2.6, damp = 0.983;
    sim.gust = 0;
    for (let c = 0; c < C; c++) {
      const cn = c / (C - 1);
      for (let r = 0; r < R; r++) {
        const i = c * R + r;
        if (r === 0) {
          px[i] = x[i]; py[i] = y[i];
          x[i] = ix[i] + 1.1 * Math.sin(tm * 0.62 + c * 0.37) + 0.9 * Math.sin(tm * 0.27 + 0.2);
          y[i] = iy[i];
          continue;
        }
        const s = r / (R - 1);
        const wx = windNow(cn, s, tm);
        if (s > 0.78) sim.gust = Math.max(sim.gust, wx / 44);
        const ax = wx - (x[i] - ix[i]) * kx + 2.2 * Math.sin(tm * 1.3 + c * 0.5 + r * 0.4) * s;
        const ay = 14 - (y[i] - iy[i]) * ky + 4.5 * Math.sin(tm * 0.5 + c * 0.28) * s;
        const vx = (x[i] - px[i]) * damp, vy = (y[i] - py[i]) * damp;
        px[i] = x[i]; py[i] = y[i];
        x[i] += vx + ax * h2;
        y[i] += vy + ay * h2;
      }
    }
    sim.gust = clamp(sim.gust, 0, 1);
    // constraints — vertical links are stiff, horizontal / shear links let folds breathe
    for (let it = 0; it < 3; it++) {
      for (let c = 0; c < C; c++) {
        for (let r = 0; r < R - 1; r++) {
          const i = c * R + r, j = i + 1; const rest = restV[i];
          let dx = x[j] - x[i], dy = y[j] - y[i];
          let d = Math.hypot(dx, dy) || 1e-4; const diff = (d - rest) / d;
          if (r === 0) { x[j] -= dx * diff; y[j] -= dy * diff; }
          else { dx *= diff * 0.5; dy *= diff * 0.5; x[i] += dx; y[i] += dy; x[j] -= dx; y[j] -= dy; }
        }
      }
      for (let c = 0; c < C - 1; c++) {
        for (let r = 0; r < R; r++) {
          const i = c * R + r, j = i + R;
          const rest = Math.abs(restH[c * R + r]) * (1 + 0.015 * Math.sin(sim.time * 0.7 + c * 0.8 + r * 0.6));
          let dx = x[j] - x[i], dy = y[j] - y[i];
          const d = Math.hypot(dx, dy) || 1e-4;
          const diff = ((d - rest) / d) * 0.24;
          dx *= diff * 0.5; dy *= diff * 0.5;
          x[i] += dx; y[i] += dy; x[j] -= dx; y[j] -= dy;
          if (r < R - 1) {
            // gentle shear coupling
            let ax = x[j + 1] - x[i], ay = y[j + 1] - y[i];
            let ad = Math.hypot(ax, ay) || 1e-4; let df = ((ad - restD[i * 2]) / ad) * 0.085 * 0.5;
            x[i] += ax * df; y[i] += ay * df; x[j + 1] -= ax * df; y[j + 1] -= ay * df;
            ax = x[j] - x[i + 1]; ay = y[j] - y[i + 1];
            ad = Math.hypot(ax, ay) || 1e-4; df = ((ad - restD[i * 2 + 1]) / ad) * 0.085 * 0.5;
            x[i + 1] += ax * df; y[i + 1] += ay * df; x[j] -= ax * df; y[j] -= ay * df;
          }
        }
      }
      for (let c = 0; c < C; c++) {
        const i = c * R;
        const ax = ix[i] + 1.1 * Math.sin(sim.time * 0.62 + c * 0.37) + 0.9 * Math.sin(sim.time * 0.27 + 0.2);
        x[i] = ax; y[i] = iy[i];
      }
    }
  }
  // safety envelope (keeps the veil anchored to the photographed curtain)
  for (let c = 0; c < C; c++) {
    for (let r = 1; r < R; r++) {
      const i = c * R + r, s = r / (R - 1);
      const lo = leftEdge(s) - 26, hi = rightEdge(s) + 17;
      if (x[i] < lo) { x[i] = lo; px[i] = lo; }
      if (x[i] > hi) { x[i] = hi; px[i] = hi; }
      if (y[i] > CUR.topY + CUR.height + 12) { y[i] = CUR.topY + CUR.height + 12; py[i] = y[i]; }
      if (x[i] < ix[i] - 44) { x[i] = ix[i] - 44; px[i] = x[i]; }
      if (x[i] > ix[i] + 38) { x[i] = ix[i] + 38; px[i] = x[i]; }
    }
  }
}

function windNow(cn, s, time) {
  const slow = Math.sin(time * 0.44 + 0.6);
  const g = Math.max(0, Math.sin(time * 0.28 - cn * 0.85 - s * 0.65 + 0.25));
  const base = 14.5 + 9.5 * slow + 5.5 * Math.sin(time * 0.73 + cn * 1.9);
  return (base * 0.58 + g * g * 29) * (0.26 + 0.74 * Math.pow(s, 1.15)) *
    (0.78 + 0.22 * Math.sin(cn * 4.6 - s * 2.2 + time * 1.02));
}

// smooth chain -> array of [x,y] via Catmull-Rom, written into reusable array
function sampleChain(sim, c, out) {
  const { R, x, y } = sim;
  const b = c * R;
  let n = 0;
  const P = (r) => { const rr = clamp(r, 0, R - 1); return [x[b + rr], y[b + rr]]; };
  for (let r = 0; r < R - 1; r++) {
    const p0 = P(r - 1), p1 = P(r), p2 = P(r + 1), p3 = P(r + 2);
    for (let q = 0; q < 2; q++) {
      const t = q * 0.5, t2 = t * t, t3 = t2 * t;
      const xx = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const yy = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out[n++] = xx; out[n++] = yy;
    }
  }
  out[n++] = x[b + R - 1]; out[n++] = y[b + R - 1];
  return n;
}

function strokePolyline(g, pts, n, x0, y0) {
  g.beginPath();
  g.moveTo(x0, y0);
  for (let i = 2; i < n * 2; i += 2) g.lineTo(pts[i], pts[i + 1]);
}

// ---------------------------------------------------------------- procedural dust

function makeMotes() {
  const r = rng(77123), arr = [];
  for (let i = 0; i < 36; i++) {
    let cx, cy;
    if (i < 7) {
      // a handful of motes hovering over the keyboard / fallboard so note echoes read in the real scene
      cx = 880 + r() * 190; cy = 335 + r() * 165;
    } else {
      const g = i % 3;
      if (g === 0) { cx = 590 + r() * 330; cy = 130 + r() * 590; }
      else if (g === 1) { cx = 800 + r() * 290; cy = 220 + r() * 470; }
      else { cx = 430 + r() * 330; cy = 160 + r() * 500; }
    }
    const big = i === 9 || i === 16 || i === 25 || i === 33;
    arr.push({
      bx: cx, by: cy,
      rx: 11 + r() * 26, ry: 7 + r() * 19,
      sx: 0.24 + r() * 0.46, sy: 0.28 + r() * 0.5,
      px: r() * 6.28, py: r() * 6.28, p2: r() * 6.28,
      tw: 0.55 + r() * 0.7,
      drift: 0.06 + r() * 0.07, dp: r() * 6.28,
      rad: big ? 3.3 + r() * 1.2 : 1.05 + r() * 1.35,
      alpha: big ? 0.19 + r() * 0.09 : 0.40 + r() * 0.38,
      big,
    });
  }
  return arr;
}

// ---------------------------------------------------------------- note helpers

const KEY_X0 = 927, KEY_X1 = 1285, KEY_Y = 464;

function collectNotes(notes, t) {
  const res = [];
  if (!notes || !notes.length) return res;
  let total = 0;
  for (let i = notes.length - 1, seen = 0; i >= 0 && seen < 18; i--, seen++) {
    const n = notes[i];
    if (!n || typeof n.t !== 'number') continue;
    const age = t - n.t;
    if (age < -0.06 || age > 4.4) continue;
    const a = clamp(age / 0.075, 0, 1);
    const env = a * Math.exp(-Math.max(0, age) / 1.35);
    if (env < 0.004) continue;
    const vel = clamp(typeof n.velocity === 'number' ? n.velocity : 0.72, 0.05, 1.2);
    const midi = clamp(typeof n.midi === 'number' ? n.midi : 60, 12, 120);
    const norm = clamp((midi - 21) / 87, 0, 1);
    const e = env * vel;
    total += e;
    res.push({ x: KEY_X0 + norm * (KEY_X1 - KEY_X0), age, env, vel, midi, norm, e });
  }
  res.total = total;
  return res;
}

// ---------------------------------------------------------------- scene factory

export function create() {
  let dead = false;
  let glowSprite = null, moteSprite = null;
  let beamLayer = null, dappleLayer = null, sunLayer = null;
  let sim = initCurtain();
  const motes = makeMotes();
  // reusable buffers for sampling the curtain chains (avoids per-frame typed-array churn)
  const chainLen = 2 + (sim.C - 1) * 4 + 2;
  const chainBufs = Array.from({ length: sim.C }, () => new Float32Array(chainLen));
  const chainViews = chainBufs.map((arr) => ({ arr, n: 0 }));
  const spacing = new Float32Array(sim.C);
  let visTime = 0;
  let lightBreath = 1;

  // cached dream-window composite
  let cache = null; // { key, dreamLayer, mixLayer?, reveal?, revealData?, noise, rw, rh, x0, y0, cw, ch, ... }
  const revState = { p: -1 };

  function ensureAssets() {
    if (!glowSprite) glowSprite = makeGlowSprite();
    if (!moteSprite) moteSprite = makeMoteSprite();
    if (!beamLayer && !dead) { beamLayer = makeBeamLayer(); dappleLayer = makeDappleLayer(); sunLayer = makeSunFleckLayer(); }
  }

  function dropCache() {
    if (!cache) return;
    killCanvas(cache.dreamLayer); killCanvas(cache.mixLayer); killCanvas(cache.reveal);
    cache = null; revState.p = -1;
  }

  function buildCache(f) {
    const { images, rect, w, h, quality } = f;
    const dpr = f.dpr || 1;
    const imgDream = images && images.dream;
    if (!imgDream || !rect || rect.w <= 0 || rect.h <= 0) { dropCache(); return false; }
    const sx = rect.w / AW, sy = rect.h / AH;
    // visible portion of the window bounding box, in CSS canvas pixels
    const bx0 = rect.x + WIN.x0 * sx, bx1 = rect.x + WIN.x1 * sx;
    const by0 = rect.y + WIN.y0 * sy, by1 = rect.y + WIN.y1 * sy;
    const cx0 = Math.max(-2, bx0), cx1 = Math.min(w + 2, bx1);
    const cy0 = Math.max(-2, by0), cy1 = Math.min(h + 2, by1);
    if (cx1 - cx0 < 2 || cy1 - cy0 < 2) { dropCache(); return false; }
    let S = quality === 'low' ? Math.min(dpr, 1) : Math.min(dpr, 2);
    const maxDim = 2600;
    S = Math.min(S, maxDim / (cx1 - cx0), maxDim / (cy1 - cy0));
    if (!(S > 0.05)) S = 0.05;
    const ix0 = Math.floor(cx0 * S), iy0 = Math.floor(cy0 * S);
    const ix1 = Math.ceil(cx1 * S), iy1 = Math.ceil(cy1 * S);
    const lw = ix1 - ix0, lh = iy1 - iy0;
    const x0 = ix0 / S, y0 = iy0 / S, cw = lw / S, ch = lh / S;
    const key = [rect.x, rect.y, rect.w, rect.h, w, h, dpr, quality, lw, lh].join('|');
    if (cache && cache.key === key && cache.img === imgDream) return true;
    dropCache();

    // mask (white panes with soft edge)
    const maskLayer = makeCanvas(lw, lh), mg = maskLayer.getContext('2d');
    mg.setTransform(S, 0, 0, S, -x0 * S, -y0 * S);
    mg.fillStyle = '#fff';
    mg.filter = `blur(${Math.max(0.8, 1.05 * S)}px)`;
    mg.beginPath();
    for (const poly of GLASS) {
      for (let i = 0; i < poly.length; i += 2) {
        const X = rect.x + poly[i] * sx, Y = rect.y + poly[i + 1] * sy;
        if (i === 0) mg.moveTo(X, Y); else mg.lineTo(X, Y);
      }
      mg.closePath();
    }
    mg.fill();
    mg.filter = 'none';

    const dreamLayer = makeCanvas(lw, lh), dg = dreamLayer.getContext('2d');
    dg.setTransform(S, 0, 0, S, -x0 * S, -y0 * S);
    dg.imageSmoothingEnabled = true; dg.imageSmoothingQuality = 'high';
    dg.drawImage(imgDream, rect.x, rect.y, rect.w, rect.h);
    dg.setTransform(1, 0, 0, 1, 0, 0);
    dg.globalCompositeOperation = 'destination-in';
    dg.drawImage(maskLayer, 0, 0);
    dg.globalCompositeOperation = 'source-over';
    killCanvas(maskLayer);

    // low-res far-to-near reveal field (only updated while 0 < progress < 1)
    const rw = clamp(Math.round(lw / 5), 72, 240), rh = clamp(Math.round(lh / 5), 48, 200);
    const noise = new Float32Array(rw * rh);
    const rn = rng(31415);
    // smooth value noise built from a few octaves on a coarse lattice
    const lat = (gw, gh) => { const a = new Float32Array(gw * gh); for (let i = 0; i < a.length; i++) a[i] = rn() * 2 - 1; return { a, gw, gh }; };
    const l1 = lat(9, 7), l2 = lat(17, 13), l3 = lat(31, 23);
    const sampleLat = (L, u, v) => {
      const x = u * (L.gw - 1), y = v * (L.gh - 1);
      const xi = Math.min(L.gw - 2, Math.floor(x)), yi = Math.min(L.gh - 2, Math.floor(y));
      const fx = x - xi, fy = y - yi, sx2 = fx * fx * (3 - 2 * fx), sy2 = fy * fy * (3 - 2 * fy);
      const a = L.a[yi * L.gw + xi], b = L.a[yi * L.gw + xi + 1], c = L.a[(yi + 1) * L.gw + xi], d = L.a[(yi + 1) * L.gw + xi + 1];
      return lerp(lerp(a, b, sx2), lerp(c, d, sx2), sy2);
    };
    for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) {
      // art-space coordinate of this cell
      const cxp = x0 + ((i + 0.5) / rw) * cw, cyp = y0 + ((j + 0.5) / rh) * ch;
      const ax = (cxp - rect.x) / sx, ay = (cyp - rect.y) / sy;
      // horizon/castle region first, then spreading outward and down into the near forest
      const radial = Math.hypot((ax - 678) / 300, (ay - 232) / 250);
      const vert = clamp((ay - 20) / 400, 0, 1.2);
      let d = 0.55 * clamp(radial, 0, 1.6) + 0.42 * vert + 0.10;
      const u = (ax - 330) / 630, v = (ay + 20) / 470;
      d += 0.085 * sampleLat(l1, u, v) + 0.05 * sampleLat(l2, u, v) + 0.025 * sampleLat(l3, u, v);
      noise[j * rw + i] = clamp(d, 0, 1.05);
    }
    // transition scratch canvases are created on demand (not needed at progress 0 or 1)
    cache = { key, img: imgDream, dreamLayer, mixLayer: null, reveal: null, revealData: null, noise, rw, rh, x0, y0, S, cw, ch, lw, lh };
    revState.p = -1;
    return true;
  }

  function updateReveal(p) {
    if (!cache) return;
    const q = Math.round(clamp(p, 0, 1) * 400) / 400;
    if (q === revState.p) return;
    revState.p = q;
    if (!cache.reveal) {
      cache.reveal = makeCanvas(cache.rw, cache.rh);
      const rg0 = cache.reveal.getContext('2d');
      cache.revealData = rg0.createImageData(cache.rw, cache.rh);
      const d = cache.revealData.data;
      for (let i = 0; i < cache.rw * cache.rh; i++) { d[i * 4] = 255; d[i * 4 + 1] = 255; d[i * 4 + 2] = 255; }
      cache.mixLayer = makeCanvas(cache.lw, cache.lh);
    }
    const { rw, rh, noise, reveal, revealData } = cache;
    const rg = reveal.getContext('2d');
    const a = revealData.data;
    const W = 0.58, off = q * (1 + W);
    for (let i = 0, n = rw * rh; i < n; i++) {
      let v = (off - noise[i]) / W;
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      v = v * v * (3 - 2 * v);
      a[i * 4 + 3] = Math.round(v * 255);
    }
    rg.putImageData(revealData, 0, 0);
  }

  function drawDream(ctx, f) {
    if (!f.images || !f.images.room || !f.images.dream) return;
    const p = clamp(typeof f.progress === 'number' ? f.progress : 0, 0, 1);
    if (p <= 0.003) return;
    if (!buildCache(f) || !cache) return;
    const c = cache;
    if (p >= 0.997) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.drawImage(c.dreamLayer, c.x0, c.y0, c.cw, c.ch);
      ctx.restore();
      return;
    }
    updateReveal(p);
    const mg = c.mixLayer.getContext('2d');
    mg.setTransform(1, 0, 0, 1, 0, 0);
    mg.globalCompositeOperation = 'source-over';
    mg.globalAlpha = 1;
    mg.clearRect(0, 0, c.lw, c.lh);
    mg.drawImage(c.dreamLayer, 0, 0);
    mg.globalCompositeOperation = 'destination-in';
    mg.imageSmoothingEnabled = true;
    mg.imageSmoothingQuality = 'high';
    mg.drawImage(c.reveal, 0, 0, c.rw, c.rh, 0, 0, c.lw, c.lh);
    mg.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c.mixLayer, c.x0, c.y0, c.cw, c.ch);
    ctx.restore();
  }

  // ------------------------------------------------------------ curtain drawing (art coords)

  function drawCurtain(ctx, windNorm, notesTotal) {
    const { C, R, x, y } = sim;
    if (!sim.ready) return;
    const g = ctx;
    const lightMul = 1 + 0.07 * Math.sin(sim.time * 0.52) + 0.10 * windNorm + 0.12 * Math.min(1, notesTotal);

    // vertical alpha envelopes (asset coords)
    const hi = g.createLinearGradient(0, 0, 0, 712);
    hi.addColorStop(0, 'rgba(255,247,231,0.55)');
    hi.addColorStop(0.18, 'rgba(255,245,226,0.95)');
    hi.addColorStop(0.47, 'rgba(255,243,223,1)');
    hi.addColorStop(0.7, 'rgba(255,240,218,0.86)');
    hi.addColorStop(0.9, 'rgba(255,236,212,0.55)');
    hi.addColorStop(1, 'rgba(255,236,212,0.5)');
    const sh = g.createLinearGradient(0, 0, 0, 712);
    sh.addColorStop(0, 'rgba(84,58,36,0.55)');
    sh.addColorStop(0.32, 'rgba(84,58,36,1)');
    sh.addColorStop(0.7, 'rgba(84,58,36,0.9)');
    sh.addColorStop(1, 'rgba(84,58,36,0.55)');

    // sample chains once into reusable buffers
    for (let c = 0; c < C; c++) {
      const arr = chainBufs[c];
      chainViews[c].n = sampleChain(sim, c, arr) >> 1;
    }
    const chains = chainViews;

    g.save();
    // keep all moving gauze inside the photographed cloth silhouette (no ghost hem / edge on floor or window)
    g.beginPath();
    for (let i = 0; i < CURTAIN_CLIP.length; i += 2) {
      if (i === 0) g.moveTo(CURTAIN_CLIP[i], CURTAIN_CLIP[i + 1]); else g.lineTo(CURTAIN_CLIP[i], CURTAIN_CLIP[i + 1]);
    }
    g.closePath(); g.clip();
    // 1) translucent moving veil bounded by simulated cloth edges
    {
      const L = chains[0], Rt = chains[C - 1];
      g.beginPath();
      g.moveTo(L.arr[0], L.arr[1]);
      for (let k = 1; k < L.n; k++) g.lineTo(L.arr[k * 2], L.arr[k * 2 + 1]);
      // hem with a soft scallop following intermediate columns
      for (let c = 1; c < C; c++) {
        const i = c * R + (R - 1);
        g.lineTo(x[i], y[i]);
      }
      for (let k = Rt.n - 1; k >= 0; k--) g.lineTo(Rt.arr[k * 2], Rt.arr[k * 2 + 1]);
      g.closePath();
      const vg = g.createLinearGradient(0, -10, 0, 712);
      vg.addColorStop(0, 'rgba(255,246,230,0.055)');
      vg.addColorStop(0.22, 'rgba(255,244,224,0.11)');
      vg.addColorStop(0.46, 'rgba(255,241,217,0.145)');
      vg.addColorStop(0.68, 'rgba(252,232,204,0.10)');
      vg.addColorStop(0.9, 'rgba(247,224,192,0.065)');
      vg.addColorStop(1, 'rgba(245,220,188,0.08)');
      g.fillStyle = vg;
      g.globalAlpha = clamp(0.86 * lightMul, 0, 1.2);
      g.fill();
    }
    // 2) soft fold ribbons: light where the simulated cloth opens, shade where it gathers
    g.lineCap = 'round'; g.lineJoin = 'round';
    // measure dynamic spacing for each strip
    let meanSp = 0;
    for (let c = 0; c < C - 1; c++) {
      let sp = 0, sr = 0;
      for (let r = 2; r < R - 2; r++) { const i = c * R + r; sp += Math.hypot(x[i + R] - x[i], y[i + R] - y[i]); sr += Math.abs(sim.restH[i]); }
      spacing[c] = sp / sr - 1; meanSp += spacing[c];
    }
    meanSp /= (C - 1);
    for (let c = 0; c < C - 1; c++) spacing[c] -= meanSp;
    // spacing[c] now centered deviation for strip c (c < C-1). Column lighting from adjacent strips.
    for (let c = 0; c < C; c++) {
      const sdev = c === 0 ? spacing[0] : c === C - 1 ? spacing[C - 2] : (spacing[c - 1] + spacing[c]) * 0.5;
      const light = clamp(0.5 + sdev * 2.3 + sim.bias[c] * 0.46 + 0.08 * Math.sin(sim.time * 0.9 + c * 0.8), 0, 1);
      const ch = chains[c];
      const wd = sim.width[c];
      if (light > 0.5) {
        const a = (light - 0.5) * 2;
        g.strokeStyle = hi;
        g.globalAlpha = clamp(a * 0.24 * lightMul, 0, 0.7);
        strokePolyline(g, ch.arr, ch.n, ch.arr[0], ch.arr[1]); g.lineWidth = 12.5 * wd; g.stroke();
        g.globalAlpha = clamp(a * 0.23 * lightMul, 0, 0.7);
        g.lineWidth = 4.2 * wd; g.stroke();
      } else {
        const a = (0.5 - light) * 2;
        g.strokeStyle = sh;
        g.globalAlpha = clamp(a * 0.20, 0, 0.55);
        strokePolyline(g, ch.arr, ch.n, ch.arr[0], ch.arr[1]); g.lineWidth = 10.5 * wd; g.stroke();
        g.globalAlpha = clamp(a * 0.15, 0, 0.5);
        g.lineWidth = 3.6 * wd; g.stroke();
      }
    }
    // 3) luminous right-hand rim where sunlight passes through the gauze
    {
      const Rt = chains[C - 1];
      g.strokeStyle = hi;
      g.globalAlpha = clamp(0.20 * lightMul, 0, 0.6);
      strokePolyline(g, Rt.arr, Rt.n, Rt.arr[0], Rt.arr[1]); g.lineWidth = 6.0; g.stroke();
      g.globalAlpha = clamp(0.42 * lightMul, 0, 0.85);
      g.lineWidth = 2.0; g.stroke();
    }
    // 4) soft sunlit bloom through the upper gauze
    {
      const bg = g.createRadialGradient(292, 295, 8, 292, 295, 185);
      bg.addColorStop(0, 'rgba(255,243,220,0.13)');
      bg.addColorStop(0.55, 'rgba(255,236,205,0.055)');
      bg.addColorStop(1, 'rgba(255,232,198,0)');
      g.globalCompositeOperation = 'screen';
      g.globalAlpha = clamp((0.72 + 0.18 * windNorm + 0.2 * Math.min(1, notesTotal)) * (0.94 + 0.06 * Math.sin(sim.time * 0.4)), 0, 1.2);
      g.fillStyle = bg;
      g.beginPath(); g.ellipse(292, 300, 132, 310, 0, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }

  // ------------------------------------------------------------ notes, reflections, dust

  function drawNotes(ctx, f, notes) {
    if (!notes.length) return;
    const keyG = glowSprite;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const n of notes) {
      const w = lerp(106, 60, n.norm) * (0.9 + 0.2 * n.env);
      const a = clamp(n.e, 0, 1.15);
      const breathe = 0.86 + 0.14 * Math.sin(n.age * 3.1 + n.midi * 0.31);
      // soft reflection on the key surface
      ctx.globalAlpha = clamp(0.54 * a * breathe, 0, 0.72);
      ctx.drawImage(keyG, n.x - w * 0.56, 447, w * 1.12, 32);
      // narrow specular streak across the glossy white keys
      ctx.globalAlpha = clamp(0.50 * a * breathe, 0, 0.78);
      ctx.drawImage(keyG, n.x - w * 0.28, 456, w * 0.56, 10);
      // small glint across polished fallboard above the keys
      ctx.globalAlpha = clamp(0.29 * a * breathe, 0, 0.48);
      ctx.drawImage(keyG, n.x - w * 0.36, 404, w * 0.72, 30);
      // faint catch-light on the polished front lip below the keys
      ctx.globalAlpha = clamp(0.22 * a * breathe, 0, 0.38);
      ctx.drawImage(keyG, n.x - w * 0.42, 492, w * 0.84, 14);
      // whisper of warm air above the keys (very restrained)
      ctx.globalAlpha = clamp(0.095 * a * (0.8 + 0.2 * Math.sin(n.age * 1.9 + n.midi)), 0, 0.19);
      ctx.drawImage(keyG, n.x - w * 0.96, 330 + 6 * Math.sin(n.age * 0.8), w * 1.92, 122);
    }
    ctx.restore();
  }

  function drawDust(ctx, f, notes) {
    if (!moteSprite) return;
    const t = visTime;
    const quality = f.quality === 'low' ? 0.58 : 1;
    const count = Math.floor(motes.length * quality);
    const keys = notes;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < count; i++) {
      const m = motes[i];
      // gentle looping drift plus slow wind bias
      const slow = Math.sin(t * 0.085 + m.dp);
      let x = m.bx + Math.sin(t * m.sx + m.px) * m.rx + slow * 26 + sim.gust * 10 * (0.6 + 0.4 * Math.sin(m.p2));
      let y = m.by + Math.cos(t * m.sy + m.py) * m.ry + Math.sin(t * 0.13 + m.p2) * 7 - sim.gust * 6 * m.big;
      // note echo: motes near the struck key stir and brighten, all dust breathes faintly
      let local = 0, global = 0;
      for (let k = 0; k < keys.length; k++) {
        const n = keys[k];
        const dx = (x - (n.x - 30)) / 195;
        const g = n.e * Math.exp(-dx * dx);
        local += g;
        global += n.e;
      }
      local = Math.min(local, 1.4); global = Math.min(global, 1.6);
      if (local > 0.001) {
        const lift = local * (2.5 + 2.0 * Math.sin(t * 1.6 + m.px));
        x += local * 5.0 * Math.sin(m.px + t * 0.7);
        y -= Math.max(0, lift);
      }
      // viewport culling in art space
      if (x < -30 || x > AW + 30 || y < -20 || y > AH + 20) continue;
      const tw = 0.58 + 0.42 * Math.sin(t * m.tw + m.p2);
      let alpha = m.alpha * (0.62 + 0.38 * tw);
      alpha *= 1 + local * 1.55 + global * 0.20;
      // soft union with shafts: keep motes in the lit air mostly, a few drift into shade
      alpha *= 0.74 + 0.26 * smooth(0.15, 0.75, 0.5 + 0.5 * Math.sin(x * 0.011 + y * 0.008 + 1.3));
      if (alpha < 0.02) continue;
      const r = m.rad * (1 + local * 0.16 + (m.big ? 0.06 * Math.sin(t * 0.5 + m.px) : 0));
      ctx.globalAlpha = clamp(alpha, 0, 0.9);
      ctx.drawImage(moteSprite, x - r * 1.65, y - r * 1.65, r * 3.3, r * 3.3);
    }
    ctx.restore();
  }

  // ------------------------------------------------------------ main draw

  function draw(f) {
    if (dead || !f || !f.ctx) return;
    const ctx = f.ctx, w = f.w, h = f.h, rect = f.rect, dpr = f.dpr || 1;
    const images = f.images || {};
    const still = !!f.still;
    const quality = f.quality === 'low' ? 'low' : 'high';
    const dt = clamp(typeof f.dt === 'number' ? f.dt : 0, 0, 0.05);
    ensureAssets();

    if (!rect || rect.w <= 0 || rect.h <= 0) return;

    // ---- 2. advance internal clock / cloth only while the scene is live
    if (!still && dt > 0) {
      visTime += dt;
      stepCurtain(sim, dt);
      sim.ready = true;
    } else if (!sim.ready) {
      sim.ready = true;
    }
    const kx = rect.w / AW, ky = rect.h / AH;
    const notes = collectNotes(f.notes, f.t);
    const notesTotal = Math.min(1.5, notes.total || 0);
    const windNorm = clamp(sim.gust, 0, 1);
    lightBreath = 1 + 0.05 * Math.sin(visTime * 0.6) + 0.13 * windNorm + 0.16 * Math.min(1, notesTotal);

    // ---- 3. window replacement (city → fairy tale, far → near)
    drawDream(ctx, f);

    // ---- 4. soft Tyndall shafts + window bloom (cached, additive)
    {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = clamp(0.96 * lightBreath, 0, 1.2);
      const dx = (Math.sin(visTime * 0.19) * 2.6 + windNorm * 2.2) * kx;
      ctx.drawImage(beamLayer, rect.x + dx, rect.y, rect.w, rect.h);
      ctx.restore();
    }

    // ---- 5. drifting leaf shadows on floor / wall / sunlit furniture (cached multiply layer)
    {
      const dxA = Math.sin(visTime * 0.31) * 7.5 + windNorm * 4.5 + Math.sin(visTime * 0.83 + 1.1) * 1.4;
      const dyA = Math.cos(visTime * 0.23 + 0.4) * 2.6 + 1.6 * Math.sin(visTime * 0.61);
      const dxF = Math.sin(visTime * 0.27 + 2.0) * 5.5 - windNorm * 3.0;
      const dyF = Math.cos(visTime * 0.19 + 1.2) * 2.2;
      const bx = rect.x + DAPPLE_BOX.x * kx + dxA * kx;
      const by = rect.y + DAPPLE_BOX.y * ky + dyA * ky;
      const bw = DAPPLE_BOX.w * kx, bh = DAPPLE_BOX.h * ky;
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = clamp(0.125 * (0.9 + 0.1 * lightBreath), 0, 0.3);
      ctx.drawImage(dappleLayer, bx, by, bw, bh);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = clamp(0.26 * (0.82 + 0.18 * lightBreath), 0, 0.5);
      ctx.drawImage(sunLayer, rect.x + DAPPLE_BOX.x * kx + dxF * kx, rect.y + DAPPLE_BOX.y * ky + dyF * ky, bw, bh);
      ctx.restore();
    }

    // ---- 6. everything else in clean art-space coordinates
    ctx.save();
    ctx.translate(rect.x, rect.y);
    ctx.scale(kx, ky);

    // skip curtain if the phone crop cannot see it (x<~360 art px)
    const visLeft = -rect.x / kx, visRight = (w - rect.x) / kx;
    if (visRight > 130 && visLeft < 380) drawCurtain(ctx, windNorm, notes.total || 0);

    drawNotes(ctx, f, notes);
    ctx.restore();

    // dust in art space (drawn after curtain & notes so it catches the light)
    ctx.save();
    ctx.translate(rect.x, rect.y);
    ctx.scale(kx, ky);
    drawDust(ctx, f, notes);
    ctx.restore();
  }

  function dispose() {
    dead = true;
    dropCache();
    killCanvas(glowSprite); killCanvas(moteSprite);
    killCanvas(beamLayer); killCanvas(dappleLayer); killCanvas(sunLayer);
    glowSprite = moteSprite = beamLayer = dappleLayer = sunLayer = null;
    chainBufs.length = 0; chainViews.length = 0;
    sim = null;
  }

  return { draw, dispose };
}
