// Chapter 3 — "面向落日的人": sea, sky and the passage of light.
// Pure Canvas 2D. No DOM/listeners/assets beyond images.sea; the host owns UI, RAF and audio.

const ART_W = 1672;
const ART_H = 941;
const SKY_H = 548;
const SUN = { x: 1036.4, y: 496.0 };
const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;
const fract = (x) => x - Math.floor(x);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mixC = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Art-space geometry (image pixels of reader/art/sea.webp, 1672 × 941)
// ---------------------------------------------------------------------------
const HOR = new Float32Array(ART_W + 1);
for (let x = 0; x <= ART_W; x++) HOR[x] = 531.6 + (0.5 - x / ART_W) * 6.2;
const horAt = (x) => 531.6 + (0.5 - x / ART_W) * 6.2;
const hm = horAt(ART_W * 0.5);

function buildCurve(anchors) {
  const arr = new Float32Array(ART_W + 1);
  const n = anchors.length;
  for (let x = 0; x <= ART_W; x++) {
    if (x <= anchors[0][0]) { arr[x] = anchors[0][1]; continue; }
    if (x >= anchors[n - 1][0]) { arr[x] = anchors[n - 1][1]; continue; }
    let i = 1;
    while (i < n - 1 && x > anchors[i][0]) i++;
    const a = anchors[i - 1], b = anchors[i];
    const p = anchors[Math.max(0, i - 2)], q = anchors[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0];
    const t = (x - a[0]) / dx;
    const m0 = ((b[1] - p[1]) / (b[0] - p[0])) * dx;
    const m1 = ((q[1] - a[1]) / (q[0] - a[0])) * dx;
    const t2 = t * t, t3 = t2 * t;
    arr[x] = (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * m1;
  }
  return arr;
}

// Traced from the actual shoreline foam edge in the photograph.
const SHORE = buildCurve([
  [0, 851], [150, 835], [300, 820], [450, 804], [600, 787], [700, 777], [770, 766],
  [900, 758], [1036, 747], [1150, 739], [1250, 731], [1320, 720], [1390, 709],
  [1450, 712], [1550, 720], [1672, 730],
]);
const SHORE_MIN = 705, SHORE_MAX = 853;
const SHORE_SLOPE_L = (SHORE[12] - SHORE[0]) / 12;
const SHORE_SLOPE_R = (SHORE[ART_W] - SHORE[ART_W - 12]) / 12;
function shoreAt(x) {
  if (x <= 0) return SHORE[0] + x * SHORE_SLOPE_L;
  if (x >= ART_W) return SHORE[ART_W] + (x - ART_W) * SHORE_SLOPE_R;
  const xi = x | 0, f = x - xi;
  return SHORE[xi] + (SHORE[xi + 1] - SHORE[xi]) * f;
}
const sm = shoreAt(ART_W * 0.5);

// Breaking-wave foam band just seaward of the swash zone.
const CREST = buildCurve([
  [-20, 692], [200, 689], [500, 684], [700, 676], [900, 668], [1100, 666], [1300, 660], [1450, 650], [1692, 653],
]);
function crestAt(x) {
  const xi = clamp(x | 0, 0, ART_W);
  return CREST[xi];
}

// Piecewise linear palette between the four photographic keys (golden, afterglow, blue hour, night).
function phaseColor(p, c0, c1, c2, c3) {
  if (p <= 0.36) return mixC(c0, c1, clamp(p / 0.36));
  if (p <= 0.68) return mixC(c1, c2, clamp((p - 0.36) / 0.32));
  return mixC(c2, c3, clamp((p - 0.68) / 0.32));
}

// ---------------------------------------------------------------------------
// Photographic grading keys (baked once from the real image)
// ---------------------------------------------------------------------------
const KEYS = {
  afterglow: {
    sky: {
      zen: [[34, 44, 70], [72, 74, 102], [132, 110, 122]],
      hn: [[52, 46, 68], [100, 66, 78], [168, 102, 90]],
      glow: [[84, 44, 54], [164, 70, 50], [255, 148, 66]],
      agSigma: 0.19, agV: [0.28, 1], agPow: 1.5, agK: 0.9, tone: [46, 122],
    },
    sea: {
      far: [[24, 34, 54], [56, 50, 66], [128, 88, 78]],
      near: [[18, 28, 46], [34, 38, 56], [76, 64, 70]],
      glow: [[48, 34, 48], [108, 58, 52], [214, 112, 58]],
      agSigma: 0.095, agPow: 2.8, agK: 0.85, tone: [38, 112],
    },
    sand: {
      shallow: [[16, 21, 35], [38, 35, 48], [84, 60, 60]],
      deep: [[14, 18, 30], [30, 30, 42], [64, 50, 54]],
      glow: [[30, 24, 36], [66, 42, 46], [132, 74, 54]],
      deepK: 0.4, agSigma: 0.12, agPow: 1.5, agK: 0.7, tone: [52, 90],
    },
  },
  blue: {
    sky: {
      zen: [[11, 22, 48], [30, 50, 88], [82, 100, 138]],
      hn: [[30, 46, 78], [58, 78, 114], [112, 130, 166]],
      glow: [[56, 54, 86], [118, 88, 106], [196, 134, 128]],
      agSigma: 0.17, agV: [0.42, 1], agPow: 1.7, agK: 0.82, tone: [50, 120],
    },
    sea: {
      far: [[16, 30, 54], [34, 56, 86], [86, 108, 138]],
      near: [[12, 24, 46], [26, 44, 72], [72, 92, 122]],
      glow: [[44, 50, 78], [92, 84, 104], [160, 122, 124]],
      agSigma: 0.17, agPow: 2.1, agK: 0.46, tone: [38, 112],
    },
    sand: {
      shallow: [[10, 19, 37], [28, 44, 72], [70, 90, 122]],
      deep: [[8, 16, 32], [22, 36, 62], [54, 74, 104]],
      glow: [[30, 40, 64], [62, 68, 94], [110, 100, 118]],
      deepK: 0.45, agSigma: 0.2, agPow: 0, agK: 0.13, tone: [58, 86],
    },
  },
  night: {
    sky: {
      zen: [[4, 8, 18], [11, 20, 40], [27, 40, 70]],
      hn: [[12, 22, 42], [25, 40, 68], [50, 68, 98]],
      glow: [[20, 30, 54], [38, 50, 80], [66, 76, 108]],
      agSigma: 0.25, agV: [0.45, 1], agPow: 1.8, agK: 0.48, tone: [46, 120],
    },
    sea: {
      far: [[9, 18, 36], [23, 38, 64], [52, 74, 106]],
      near: [[5, 11, 24], [13, 25, 45], [36, 56, 86]],
      glow: [[16, 26, 48], [36, 48, 76], [68, 80, 108]],
      agSigma: 0.2, agPow: 2.6, agK: 0.16, tone: [44, 110],
    },
    sand: {
      shallow: [[4, 8, 17], [13, 23, 41], [32, 48, 74]],
      deep: [[4, 8, 16], [10, 18, 34], [24, 38, 60]],
      glow: [[10, 17, 32], [24, 34, 56], [48, 62, 90]],
      deepK: 0.4, agSigma: 0.23, agPow: 0, agK: 0.055, tone: [62, 80],
    },
  },
};

// Replace the photographed sun disc with the surrounding halo (pixel patch only).
function removeSunPixels(base) {
  const W = ART_W, H = ART_H;
  const cx = SUN.x, cy = SUN.y;
  const bil = (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const i = (y0 * W + x0) * 4;
    const i10 = i + 4, i01 = i + W * 4, i11 = i01 + 4;
    return [
      mix(mix(base[i], base[i10], fx), mix(base[i01], base[i11], fx), fy),
      mix(mix(base[i + 1], base[i10 + 1], fx), mix(base[i01 + 1], base[i11 + 1], fx), fy),
      mix(mix(base[i + 2], base[i10 + 2], fx), mix(base[i01 + 2], base[i11 + 2], fx), fy),
    ];
  };
  const R0 = 9.7, R1 = 14.8, RS = 15.6;
  for (let y = Math.floor(cy - R1); y <= cy + R1; y++) {
    for (let x = Math.floor(cx - R1); x <= cx + R1; x++) {
      const dx = x - cx + 0.5, dy = y - cy + 0.5;
      const r = Math.hypot(dx, dy);
      if (r > R1) continue;
      const ang = Math.atan2(dy, dx);
      let sr = 0, sg = 0, sb = 0, ws = 0;
      for (let k = -4; k <= 4; k++) {
        const a = ang + k * 0.05;
        const sx = cx + Math.cos(a) * RS - 0.5, sy = cy + Math.sin(a) * RS - 0.5;
        const w = Math.exp(-k * k * 0.2);
        const c = bil(sx, sy);
        sr += c[0] * w; sg += c[1] * w; sb += c[2] * w; ws += w;
      }
      const a = 1 - smooth(R0, R1, r);
      const rad = 1 + 0.02 * (1 - smooth(0, 9, r));
      const i = (y * W + x) * 4;
      base[i] = clamp(mix(base[i], (sr / ws) * rad, a), 0, 255);
      base[i + 1] = clamp(mix(base[i + 1], (sg / ws) * rad, a), 0, 255);
      base[i + 2] = clamp(mix(base[i + 2], (sb / ws) * rad, a), 0, 255);
    }
  }
}

// Pillar-free luminance field: the original reflection column is treated as additive sunlight
// and removed from the low-frequency luminance while preserving ripples and the foam line.
function makeCleanL(L0) {
  const W = ART_W, H = ART_H;
  const X0 = 850, X1 = 1225, Y0 = 528, Y1 = 916;
  const nx = X1 - X0 + 1, ny = Y1 - Y0 + 1;
  const sigma = 12, rad = 32;
  const gw = new Float32Array(rad * 2 + 1);
  for (let k = -rad; k <= rad; k++) gw[k + rad] = Math.exp((-k * k) / (2 * sigma * sigma));
  const lowX = new Float32Array(nx * ny);
  for (let yy = 0; yy < ny; yy++) {
    const y = Y0 + yy;
    const row = y * W;
    for (let xx = 0; xx < nx; xx++) {
      const x = X0 + xx;
      let s = 0, ws = 0;
      for (let k = -rad; k <= rad; k++) {
        const w = gw[k + rad];
        s += L0[row + clamp(x + k, 0, W - 1)] * w;
        ws += w;
      }
      lowX[yy * nx + xx] = s / ws;
    }
  }
  const low = new Float32Array(nx * ny);
  for (let yy = 0; yy < ny; yy++) {
    const r0 = Math.max(0, yy - 1) * nx, r1 = yy * nx, r2 = Math.min(ny - 1, yy + 1) * nx;
    for (let xx = 0; xx < nx; xx++) low[r1 + xx] = (lowX[r0 + xx] + 2 * lowX[r1 + xx] + lowX[r2 + xx]) / 4;
  }
  const clean = new Float32Array(L0);
  for (let yy = 0; yy < ny; yy++) {
    const y = Y0 + yy;
    const vmask = smooth(530.5, 538, y) * (1 - smooth(880, 910, y));
    if (vmask <= 0) continue;
    const half = 42 + 22 * smooth(560, 760, y) + 8 * smooth(760, 870, y);
    let lb = 0, rb = 0, nb = 0;
    for (let k = -3; k <= 3; k++) {
      const y2 = clamp(y + k, 0, H - 1) | 0;
      let l = 0, r = 0;
      for (let i = 0; i < 18; i++) {
        l += L0[y2 * W + ((SUN.x - half - 24 - i) | 0)];
        r += L0[y2 * W + ((SUN.x + half + 7 + i) | 0)];
      }
      lb += l / 18; rb += r / 18; nb++;
    }
    lb /= nb; rb /= nb;
    const cxl = SUN.x - half - 15, cxr = SUN.x + half + 15;
    for (let x = Math.max(X0, Math.ceil(SUN.x - half)); x <= Math.min(X1, Math.floor(SUN.x + half)); x++) {
      const d = Math.abs(x - SUN.x);
      const m = (1 - smooth(half * 0.62, half, d)) * vmask;
      if (m <= 0.001) continue;
      const xx = x - X0;
      const baseline = mix(lb, rb, clamp((x - cxl) / (cxr - cxl)));
      const hi = L0[y * W + x] - low[yy * nx + xx];
      const protect = smooth(7, 2, Math.abs(y - shoreAt(x)));
      const target = baseline + hi * mix(0.34, 0.9, protect);
      clean[y * W + x] = mix(L0[y * W + x], target, m);
    }
  }
  return clean;
}

function makeToneLut(lo, range) {
  const lut = new Uint16Array(512);
  for (let i = 0; i < 512; i++) {
    const L = i * 0.5;
    lut[i] = Math.round(511 * smooth(0, 1, clamp((L - lo) / range)));
  }
  return lut;
}

function fillLut(lut, A, B, C) {
  for (let i = 0; i < 512; i++) {
    const t = i / 511;
    let s, a, b;
    if (t < 0.5) { s = smooth(0, 0.5, t); a = A; b = B; } else { s = smooth(0.5, 1, t); a = B; b = C; }
    const o = i * 3;
    lut[o] = a[0] + (b[0] - a[0]) * s;
    lut[o + 1] = a[1] + (b[1] - a[1]) * s;
    lut[o + 2] = a[2] + (b[2] - a[2]) * s;
  }
}

function bakePlate(key, cleanL) {
  const W = ART_W, H = ART_H;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const c2 = canvas.getContext('2d');
  const img = c2.createImageData(W, H);
  const out = img.data;

  const toneSky = makeToneLut(key.sky.tone[0], key.sky.tone[1]);
  const toneSea = makeToneLut(key.sea.tone[0], key.sea.tone[1]);
  const toneSand = makeToneLut(key.sand.tone[0], key.sand.tone[1]);

  const gxSky = new Float32Array(W), gxSea = new Float32Array(W), gxSand = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const xn = (x + 0.5) / W;
    gxSky[x] = Math.exp(-Math.pow((xn - 0.619) / key.sky.agSigma, 2));
    gxSea[x] = Math.exp(-Math.pow((xn - 0.619) / key.sea.agSigma, 2));
    gxSand[x] = Math.exp(-Math.pow((xn - 0.619) / key.sand.agSigma, 2));
  }

  const L = (n) => new Float32Array(512 * 3);
  const zS = L(), gS = L(), zW = L(), gW = L(), zB = L(), gB = L();
  const sa = [0, 0, 0], sb = [0, 0, 0], sc = [0, 0, 0];
  const blendStops = (a, b, t, outArr, idx) => {
    outArr[idx] = [mix(a[0][0], b[0][0], t), mix(a[0][1], b[0][1], t), mix(a[0][2], b[0][2], t)];
    outArr[idx + 1] = [mix(a[1][0], b[1][0], t), mix(a[1][1], b[1][1], t), mix(a[1][2], b[1][2], t)];
    outArr[idx + 2] = [mix(a[2][0], b[2][0], t), mix(a[2][1], b[2][1], t), mix(a[2][2], b[2][2], t)];
  };
  const stopsZ = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const stopsG = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];

  for (let y = 0; y < H; y++) {
    const needSky = y < 536;
    const needSea = y >= 528 && y < SHORE_MAX;
    const needSand = y >= SHORE_MIN;
    let qSky = 0, qSea = 0, qSand = 0;

    if (needSky) {
      const v = clamp(y / hm);
      const vp = smooth(0.05, 0.99, v);
      blendStops(key.sky.zen, key.sky.hn, vp, stopsZ, 0);
      key.sky.glow.forEach((c, i) => { stopsG[i] = c; });
      fillLut(zS, stopsZ[0], stopsZ[1], stopsZ[2]);
      fillLut(gS, stopsG[0], stopsG[1], stopsG[2]);
      qSky = key.sky.agK * Math.pow(smooth(key.sky.agV[0], key.sky.agV[1], v), key.sky.agPow);
    }
    if (needSea) {
      const depth = clamp((y - hm) / (sm - hm));
      const ds = smooth(0, 1, depth);
      blendStops(key.sea.far, key.sea.near, ds, stopsZ, 0);
      key.sea.glow.forEach((c, i) => { stopsG[i] = c; });
      fillLut(zW, stopsZ[0], stopsZ[1], stopsZ[2]);
      fillLut(gW, stopsG[0], stopsG[1], stopsG[2]);
      qSea = key.sea.agK * (key.sea.agPow > 0 ? Math.pow(1 - depth, key.sea.agPow) : 1);
    }
    if (needSand) {
      const d = clamp((y - sm) / (H - sm));
      blendStops(key.sand.shallow, key.sand.deep, clamp(d * key.sand.deepK), stopsZ, 0);
      key.sand.glow.forEach((c, i) => { stopsG[i] = c; });
      fillLut(zB, stopsZ[0], stopsZ[1], stopsZ[2]);
      fillLut(gB, stopsG[0], stopsG[1], stopsG[2]);
      qSand = key.sand.agK * (key.sand.agPow > 0 ? Math.pow(1 - d, key.sand.agPow) : 1);
    }

    const row = y * W * 4;
    for (let x = 0; x < W; x++) {
      const j = y * W + x;
      const Lv = cleanL[j];
      const li = Lv <= 0 ? 0 : Lv >= 255 ? 511 : (Lv * 2) | 0;
      let ti, z, g, ag;
      if (y < HOR[x]) {
        ti = toneSky[li] * 3; z = zS; g = gS; ag = gxSky[x] * qSky;
      } else if (y < SHORE[x]) {
        ti = toneSea[li] * 3; z = zW; g = gW; ag = gxSea[x] * qSea;
      } else {
        ti = toneSand[li] * 3; z = zB; g = gB; ag = gxSand[x] * qSand;
      }
      const o = row + x * 4;
      if (ag > 0.002) {
        out[o] = z[ti] + (g[ti] - z[ti]) * ag;
        out[o + 1] = z[ti + 1] + (g[ti + 1] - z[ti + 1]) * ag;
        out[o + 2] = z[ti + 2] + (g[ti + 2] - z[ti + 2]) * ag;
      } else {
        out[o] = z[ti]; out[o + 1] = z[ti + 1]; out[o + 2] = z[ti + 2];
      }
      out[o + 3] = 255;
    }
  }
  c2.putImageData(img, 0, 0);
  return canvas;
}

// ---------------------------------------------------------------------------
// Procedural photographic textures (generated once, deterministic)
// ---------------------------------------------------------------------------
function makeGlintTile(color, seed) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const rng = mulberry32(seed);
  const clusters = [];
  for (let i = 0; i < 11; i++) clusters.push([rng() * size, rng() * size]);
  const shapes = [];
  for (let i = 0; i < 86; i++) {
    const cl = clusters[(rng() * clusters.length) | 0];
    shapes.push([
      (cl[0] + (rng() - 0.5) * 86 + size) % size,
      (cl[1] + (rng() - 0.5) * 52 + size) % size,
      1.6 + Math.pow(rng(), 1.7) * 10,
      0.45 + rng() * 1.25,
      (rng() - 0.5) * 0.16,
      0.12 + Math.pow(rng(), 1.4) * 0.62,
    ]);
  }
  for (let i = 0; i < 72; i++) {
    shapes.push([rng() * size, rng() * size, 1.0 + rng() * 3.8, 0.4 + rng() * 0.9, (rng() - 0.5) * 0.3, 0.08 + rng() * 0.38]);
  }
  const one = (x, y, rx, ry, rot, a) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.scale(rx, ry);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(${color[0]},${color[1]},${color[2]},${a})`);
    gr.addColorStop(0.45, `rgba(${color[0]},${color[1]},${color[2]},${a * 0.62})`);
    gr.addColorStop(1, `rgba(${color[0]},${color[1]},${color[2]},0)`);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.fill();
    g.restore();
  };
  for (const s of shapes) {
    for (let ox = -size; ox <= size; ox += size) for (let oy = -size; oy <= size; oy += size) one(s[0] + ox, s[1] + oy, s[2], s[3], s[4], s[5]);
  }
  return c;
}

function makeFoamTile(seed) {
  const W = 256, H = 96;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rng = mulberry32(seed);
  const one = (x, y, rx, ry, rot, a) => {
    for (let ox = -W; ox <= W; ox += W) for (let oy = -H; oy <= H; oy += H) {
      g.save();
      g.translate(x + ox, y + oy);
      g.rotate(rot);
      g.scale(rx, ry);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      gr.addColorStop(0, `rgba(255,252,245,${a})`);
      gr.addColorStop(0.55, `rgba(250,248,240,${a * 0.72})`);
      gr.addColorStop(1, 'rgba(245,245,240,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, 1, 0, TAU);
      g.fill();
      g.restore();
    }
  };
  // lacy bands with organic gaps
  const bands = [21, 48, 76];
  for (let i = 0; i < 300; i++) {
    const b = bands[(rng() * bands.length) | 0];
    const x = rng() * W;
    const gate = Math.sin((x / W) * TAU * 3 + b) * 0.5 + 0.5;
    if (rng() > 0.32 + gate * 0.62) continue;
    const y = b + (rng() - 0.5) * 26 + Math.sin((x / W) * TAU * 2 + b) * 5;
    one(x, y, 0.8 + Math.pow(rng(), 1.5) * 3.2, 0.55 + rng() * 1.5, (rng() - 0.5) * 0.5, 0.22 + rng() * 0.56);
  }
  for (let i = 0; i < 36; i++) {
    const x = rng() * W, y = (rng() - 0.5) * 16 + bands[(rng() * 3) | 0];
    one(x, y, 4 + rng() * 9, 0.7 + rng() * 0.9, (rng() - 0.5) * 0.14, 0.12 + rng() * 0.25);
  }
  return c;
}

function makeWispTile(seed, freqX, freqY, threshold, sharp) {
  const W = 256, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const rng = mulberry32(seed);
  const octaves = [];
  const bs = [{ fx: 1, fy: 1.55 }, { fx: 1.5, fy: 1.8 }, { fx: 1.9, fy: 2.2 }];
  for (let o = 0; o < 5; o++) {
    const fx = Math.max(2, Math.round(freqX * Math.pow(2, o) * bs[0].fx * (1 + 0.06 * o)));
    const fy = Math.max(2, Math.round(freqY * Math.pow(2, o) * 1.0));
    const grid = new Float32Array(fx * fy);
    for (let i = 0; i < grid.length; i++) grid[i] = rng();
    octaves.push({ fx, fy, grid, amp: Math.pow(0.52, o) });
  }
  const noise = (x, y, fx, fy, grid) => {
    const gx = (x / W) * fx, gy = (y / H) * fy;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const tx = gx - x0, ty = gy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const xa = ((x0 % fx) + fx) % fx, xb = (xa + 1) % fx;
    const ya = ((y0 % fy) + fy) % fy, yb = (ya + 1) % fy;
    const a = grid[ya * fx + xa], b = grid[ya * fx + xb], d = grid[yb * fx + xa], e = grid[yb * fx + xb];
    return mix(mix(a, b, sx), mix(d, e, sx), sy);
  };
  let norm = 0;
  for (const o of octaves) norm += o.amp;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // warp for fibrous, wind-combed edges (periodic in x)
      const warp = Math.sin((x / W) * TAU * 2 + 0.4) * 5 + Math.sin((x / W) * TAU * 3 + 1.7) * 2.5;
      let n = 0;
      for (const o of octaves) n += o.amp * noise(x + Math.sin(y * 0.06 + o.fx) * 3, y + warp * (o.fy > 20 ? 0.6 : 1), o.fx, o.fy, o.grid);
      n /= norm;
      const a = clamp((n - threshold) / sharp);
      const shaped = a * a * (3 - 2 * a);
      const i = (y * W + x) * 4;
      img.data[i] = 255; img.data[i + 1] = 252; img.data[i + 2] = 248;
      img.data[i + 3] = shaped * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

// High-pass cloud detail layer derived from the photograph for gentle parallax motion.
function makeCloudLayer(L0) {
  const W = ART_W, H = SKY_H;
  const rx = 20, ry = 11;
  const hb = new Float32Array(W * H);
  const pref = new Float32Array(W + 1);
  for (let y = 0; y < H; y++) {
    let s = 0;
    pref[0] = 0;
    const row = y * W;
    for (let x = 0; x < W; x++) { s += L0[row + x]; pref[x + 1] = s; }
    for (let x = 0; x < W; x++) {
      const a = Math.max(0, x - rx), b = Math.min(W, x + rx + 1);
      hb[row + x] = (pref[b] - pref[a]) / (b - a);
    }
  }
  const blur = new Float32Array(W * H);
  const cp = new Float32Array(H + 1);
  for (let x = 0; x < W; x++) {
    cp[0] = 0;
    let s = 0;
    for (let y = 0; y < H; y++) { s += hb[y * W + x]; cp[y + 1] = s; }
    for (let y = 0; y < H; y++) {
      const a = Math.max(0, y - ry), b = Math.min(H, y + ry + 1);
      blur[y * W + x] = (cp[b] - cp[a]) / (b - a);
    }
  }
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const hy = HOR[x];
      if (y > hy - 3) continue;
      let fade = 1 - smooth(hy - 95, hy - 10, y);
      const dsun = Math.hypot(x - SUN.x, y - SUN.y);
      fade *= smooth(46, 115, dsun);
      if (fade <= 0.01) continue;
      const h = L0[y * W + x] - blur[y * W + x];
      const v = clamp(h / 32, -1, 1) * fade;
      const i = (y * W + x) * 4;
      if (v >= 0) {
        d[i] = 255; d[i + 1] = 252; d[i + 2] = 246; d[i + 3] = clamp(v * 0.95) * 255;
      } else {
        d[i] = 8; d[i + 1] = 10; d[i + 2] = 18; d[i + 3] = clamp(-v * 0.85) * 255;
      }
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

function makeStarSprites() {
  const tints = [[255, 252, 246], [206, 225, 255], [255, 235, 212]];
  return tints.map((c) => {
    const s = 32;
    const cv = document.createElement('canvas');
    cv.width = cv.height = s;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, rgb(c, 1));
    gr.addColorStop(0.1, rgb(c, 0.98));
    gr.addColorStop(0.24, rgb(c, 0.42));
    gr.addColorStop(0.52, rgb(c, 0.1));
    gr.addColorStop(1, rgb(c, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
    return cv;
  });
}

function makeStars(L0, count) {
  const rng = mulberry32(20260303);
  const stars = [];
  let guard = 0;
  while (stars.length < count && guard++ < count * 12) {
    const x = 28 + rng() * (ART_W - 56);
    const y = 8 + Math.pow(rng(), 1.18) * 470;
    const hyy = horAt(x);
    if (y > hyy - 42) continue;
    // keep stars mostly in clear sky (occluded by the brighter cloud masses)
    const lv = L0[(y | 0) * ART_W + (x | 0)];
    const occ = clamp(1 - (lv - 62) / 84);
    if (rng() > 0.28 + 0.72 * occ) continue;
    const b = Math.pow(rng(), 2.2);
    const horizonFade = smooth(hyy - 16, hyy - 105, y);
    const bright = b > 0.8;
    const size = bright ? 7.5 + rng() * 5.5 : 2.6 + b * 5.6;
    const alpha = clamp((0.22 + 0.72 * b) * (0.38 + 0.62 * occ) * (0.35 + 0.65 * horizonFade));
    stars.push({
      x, y, size,
      alpha,
      phase: rng() * TAU,
      speed: 0.5 + rng() * 1.4,
      tw: bright ? 0.08 : 0.2 + rng() * 0.14,
      tint: rng() < 0.2 ? 1 : rng() < 0.16 ? 2 : 0,
    });
  }
  return stars;
}

function makeGrainTile() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const img = g.createImageData(s, s);
  const rng = mulberry32(7719);
  for (let i = 0; i < s * s; i++) {
    const v = 128 + (rng() + rng() + rng() - 1.5) * 74;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = clamp(v, 0, 255);
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
export function create() {
  let S = null;
  let disposed = false;
  let failed = false;

  function init(img) {
    const work = document.createElement('canvas');
    work.width = ART_W; work.height = ART_H;
    const wctx = work.getContext('2d', { willReadFrequently: true });
    wctx.drawImage(img, 0, 0, ART_W, ART_H);
    let imgData;
    try {
      imgData = wctx.getImageData(0, 0, ART_W, ART_H);
    } catch (e) {
      failed = true;
      return;
    }
    const pixels = imgData.data;
    removeSunPixels(pixels);
    wctx.putImageData(imgData, 0, 0);

    // small clean patch to cover the original sun at golden hour without a full extra plate
    const patch = document.createElement('canvas');
    const PS = 48;
    patch.width = patch.height = PS;
    const patchX = Math.floor(SUN.x) - PS / 2, patchY = Math.floor(SUN.y) - PS / 2;
    patch.getContext('2d').drawImage(work, patchX, patchY, PS, PS, 0, 0, PS, PS);

    const L0 = new Float32Array(ART_W * ART_H);
    for (let i = 0, j = 0; j < L0.length; i += 4, j++) {
      L0[j] = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
    }
    const cleanL = makeCleanL(L0);

    const plates = {
      after: bakePlate(KEYS.afterglow, cleanL),
      blue: bakePlate(KEYS.blue, cleanL),
      night: bakePlate(KEYS.night, cleanL),
    };

    const glintWarm = makeGlintTile([255, 214, 150], 101);
    const glintCool = makeGlintTile([190, 214, 255], 102);
    const glintNight = makeGlintTile([158, 184, 228], 103);
    const foam = makeFoamTile(411);
    const wispA = makeWispTile(91, 3, 7, 0.5, 0.23);
    const wispB = makeWispTile(377, 2, 9, 0.53, 0.2);
    const cloudLayer = makeCloudLayer(L0);
    const starSprites = makeStarSprites();
    const stars = makeStars(L0, 156);
    const grain = makeGrainTile();

    const pctx = document.createElement('canvas').getContext('2d');
    const patterns = {
      glintWarm: pctx.createPattern(glintWarm, 'repeat'),
      glintCool: pctx.createPattern(glintCool, 'repeat'),
      glintNight: pctx.createPattern(glintNight, 'repeat'),
      foam: pctx.createPattern(foam, 'repeat'),
      wispA: pctx.createPattern(wispA, 'repeat'),
      wispB: pctx.createPattern(wispB, 'repeat'),
      grain: pctx.createPattern(grain, 'repeat'),
    };

    S = {
      plates, patch, patchX, patchY, patchSize: PS, patterns, cloudLayer, starSprites, stars,
      canvases: [work, patch, plates.after, plates.blue, plates.night, glintWarm, glintCool, glintNight, foam, wispA, wispB, cloudLayer, grain, ...starSprites],
    };
    // release the big temporary objects held by the closure of init()
    imgData = null;
  }

  function draw(f) {
    if (disposed || !f || !f.ctx) return;
    const ctx = f.ctx, rect = f.rect, w = f.w, h = f.h;
    const img = f.images && f.images.sea;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (!img || !img.complete || !img.naturalWidth) {
      // Image not ready yet: keep a quiet dusk-toned ground without throwing.
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#4d596c');
      bg.addColorStop(0.55, '#b0604a');
      bg.addColorStop(1, '#2c3b4a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      return;
    }
    if (!S && !failed) init(img);

    if (failed || !S) {
      drawFallback(ctx, f);
      ctx.restore();
      return;
    }

    const p = clamp(typeof f.progress === 'number' ? f.progress : 0);
    const low = f.quality === 'low';
    const t = Number.isFinite(f.t) ? f.t : 0;
    const nightW = smooth(0.68, 1, p);
    const starW = smooth(0.72, 0.94, p);
    const sunT = clamp(p / 0.36);
    const sunVis = 1 - smooth(0.352, 0.39, p);

    // ---- Photographic plates: exact linear crossfades between four light keys ----
    const rx = rect.x, ry = rect.y, rw = rect.w, rh = rect.h;
    if (p < 0.36) {
      const k = rw / ART_W, ky = rh / ART_H;
      ctx.drawImage(S.patch, rx + S.patchX * k, ry + S.patchY * ky, S.patchSize * k, S.patchSize * ky);
      const wa = p / 0.36;
      if (wa > 0.001) {
        ctx.globalAlpha = wa;
        ctx.drawImage(S.plates.after, rx, ry, rw, rh);
        ctx.globalAlpha = 1;
      }
    } else if (p < 0.68) {
      ctx.drawImage(S.plates.after, rx, ry, rw, rh);
      const wb = (p - 0.36) / 0.32;
      if (wb > 0.001) {
        ctx.globalAlpha = wb;
        ctx.drawImage(S.plates.blue, rx, ry, rw, rh);
        ctx.globalAlpha = 1;
      }
    } else {
      ctx.drawImage(S.plates.blue, rx, ry, rw, rh);
      const wc = (p - 0.68) / 0.32;
      if (wc > 0.001) {
        ctx.globalAlpha = wc;
        ctx.drawImage(S.plates.night, rx, ry, rw, rh);
        ctx.globalAlpha = 1;
      }
    }

    // ---- Everything below lives in art-space coordinates mapped onto rect ----
    ctx.save();
    ctx.translate(rx, ry);
    ctx.scale(rw / ART_W, rh / ART_H);

    const foamTint = phaseColor(p, [255, 232, 205], [255, 214, 190], [170, 192, 222], [88, 110, 148]);

    // ======================= SKY LAYER =======================
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-120, -120);
    ctx.lineTo(ART_W + 120, -120);
    ctx.lineTo(ART_W + 120, horAt(ART_W + 120));
    ctx.lineTo(-120, horAt(-120));
    ctx.closePath();
    ctx.clip();

    // --- Stars (night only, subtle) ---
    if (starW > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const n = low ? Math.floor(S.stars.length * 0.62) : S.stars.length;
      for (let i = 0; i < n; i++) {
        const st = S.stars[i];
        let a = st.alpha * starW;
        a *= 1 - st.tw * (0.5 + 0.5 * Math.sin(t * st.speed + st.phase));
        if (a < 0.018) continue;
        ctx.globalAlpha = clamp(a);
        const s = st.size;
        ctx.drawImage(S.starSprites[st.tint], st.x - s / 2, st.y - s / 2, s, s);
      }
      ctx.restore();
    }

    // --- Cloud parallax from photographic cloud detail ---
    {
      const dx = 3.1 * Math.sin(t * 0.047) + 1.1 * Math.sin(t * 0.113 + 0.7);
      const dy = 0.8 * Math.sin(t * 0.039 + 1.1);
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.6 * (1 - 0.22 * nightW);
      ctx.drawImage(S.cloudLayer, dx, dy - 2);
      ctx.restore();
    }

    // --- Layered drifting wisps (procedural, tileable, soft-light) ---
    const drawWisp = (pat, sx, sy, speedX, speedY, phase, alpha) => {
      const spanX = 256 * sx, spanY = 128 * sy;
      const ox = fract(t * speedX / spanX + phase) * spanX;
      const oy = fract(t * speedY / spanY + phase * 0.37) * spanY;
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = alpha * (1 - 0.2 * nightW);
      ctx.translate(ox, oy);
      ctx.scale(sx, sy);
      ctx.fillStyle = pat;
      ctx.fillRect(-ox / sx - 1, -oy / sy - 1, ART_W / sx + 3, 555 / sy + 3);
      ctx.restore();
    };
    drawWisp(S.patterns.wispA, 3.35, 2.25, 4.4, 0.45, 0.13, 0.3);
    if (!low) drawWisp(S.patterns.wispB, 2.15, 1.55, -2.6, -0.3, 0.57, 0.22);

    // --- Lingering horizon afterglow around the sunset azimuth ---
    {
      const bandA = smooth(0.2, 0.37, p) * (1 - smooth(0.5, 0.8, p));
      if (bandA > 0.004) {
        const c = phaseColor(p, [255, 172, 94], [255, 132, 58], [236, 128, 118], [118, 124, 160]);
        const cyG = horAt(SUN.x) + 2;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.translate(SUN.x, cyG);
        ctx.scale(2.65, 0.23);
        const R = 430;
        const gr = ctx.createRadialGradient(0, 0, 8, 0, 0, R);
        gr.addColorStop(0, rgb(c, bandA * 0.34));
        gr.addColorStop(0.38, rgb(c, bandA * 0.2));
        gr.addColorStop(0.72, rgb(c, bandA * 0.07));
        gr.addColorStop(1, rgb(c, 0));
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }

    // --- The sun: a real disc sinking below the sea line (clipped to the sky) ---
    if (sunVis > 0.004) {
      const hyC = horAt(SUN.x);
      const sunProgress = Math.pow(sunT, 1.23);
      const sy = SUN.y + (hyC + 8.9 - SUN.y) * sunProgress;
      const sr = 8.55 * (1 + 0.115 * sunT);
      const core = mixC([255, 252, 234], [255, 226, 166], sunT);
      const edge = mixC([255, 224, 152], [238, 112, 62], sunT);
      // soft corona, slightly flattened along the horizon
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.translate(SUN.x, Math.min(sy, hyC + 2.5));
      ctx.scale(2.05, 0.94);
      const R = 150 * (0.92 + 0.2 * sunT);
      const ca = (0.14 + 0.17 * sunT) * sunVis;
      const halo = mixC([255, 204, 118], [255, 138, 68], sunT);
      const gr = ctx.createRadialGradient(0, 0, 4, 0, 0, R);
      gr.addColorStop(0, rgb(halo, ca));
      gr.addColorStop(0.3, rgb(halo, ca * 0.44));
      gr.addColorStop(0.68, rgb(halo, ca * 0.12));
      gr.addColorStop(1, rgb(halo, 0));
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.fill();
      ctx.restore();
      // disc
      if (sy - sr < hyC + 1) {
        const gi = mixC(core, edge, 0.34);
        const ge = mixC(core, edge, 0.84);
        const dg = ctx.createRadialGradient(SUN.x, sy, sr * 0.06, SUN.x, sy, sr);
        dg.addColorStop(0, rgb(core, 1));
        dg.addColorStop(0.58, rgb(gi, 1));
        dg.addColorStop(0.86, rgb(ge, 1));
        dg.addColorStop(1, rgb(edge, 0.96));
        ctx.fillStyle = dg;
        ctx.beginPath();
        ctx.arc(SUN.x, sy, sr, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore(); // sky clip

    // ======================= WATER LAYER =======================
    const glintW = smooth(0.38, 0.68, p);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-120, horAt(-120));
    ctx.lineTo(ART_W + 120, horAt(ART_W + 120));
    ctx.lineTo(ART_W + 120, SHORE[ART_W] + 120 * SHORE_SLOPE_R);
    ctx.lineTo(ART_W + 24, shoreAt(ART_W + 24));
    for (let x = ART_W; x >= 0; x -= 24) ctx.lineTo(x, shoreAt(x));
    ctx.lineTo(-24, shoreAt(-24));
    ctx.lineTo(-120, SHORE[0] - 120 * SHORE_SLOPE_L);
    ctx.closePath();
    ctx.clip();

    // --- Slow swells rolling toward the break ---
    {
      const swellCol = phaseColor(p, [255, 206, 160], [232, 164, 142], [156, 182, 222], [94, 124, 172]);
      const swellA = 0.55 + 0.45 * smooth(0.02, 0.25, p);
      for (let k = 0; k < 2; k++) {
        const q = fract(t * (k ? 0.083 : 0.068) + k * 0.47 + 0.16);
        const env = Math.pow(Math.sin(Math.PI * q), 1.5);
        if (env < 0.03) continue;
        const yc = 548 + 96 * q;
        const amp = 5 + 2.5 * k, freq = 0.0042 + 0.0009 * k, phs = t * (k ? -0.21 : 0.17) + k * 1.7;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const strokes = [[30, 0.026], [14, 0.042], [5, 0.06]];
        for (let s = 0; s < 3; s++) {
          ctx.beginPath();
          for (let x = -30; x <= ART_W + 30; x += 56) {
            const y = yc + amp * Math.sin(x * freq + phs) + 3 * Math.sin(x * 0.011 - phs * 0.6) + (s - 1) * 2.2;
            if (x === -30) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = rgb(swellCol, strokes[s][1] * env * swellA * (k ? 0.75 : 1));
          ctx.lineWidth = strokes[s][0];
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // helper: funnel shaped reflection corridor centered on the sunset azimuth
    const corridor = (topY, height, hw0, hw1, grow, steps) => {
      ctx.beginPath();
      for (let k = 0; k <= steps; k++) {
        const r = k / steps;
        const yy = topY + height * r;
        const hw = hw0 + (hw1 - hw0) * Math.pow(r, grow);
        if (k === 0) ctx.moveTo(SUN.x - hw, yy); else ctx.lineTo(SUN.x - hw, yy);
      }
      for (let k = steps; k >= 0; k--) {
        const r = k / steps;
        const yy = topY + height * r;
        const hw = hw0 + (hw1 - hw0) * Math.pow(r, grow);
        ctx.lineTo(SUN.x + hw, yy);
      }
      ctx.closePath();
    };
    const fillPattern = (pat, x0, y0, x1, y1, sx, sy, ox, oy) => {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(sx, sy);
      ctx.fillStyle = pat;
      ctx.fillRect((x0 - ox) / sx, (y0 - oy) / sy, (x1 - x0) / sx, (y1 - y0) / sy);
      ctx.restore();
    };

    // --- Live warm reflection: descending with the sun, with moving glints ---
    const refl = smooth(0.018, 0.12, p) * (1 - smooth(0.325, 0.475, p));
    if (refl > 0.004) {
      const hyC = horAt(SUN.x);
      const rc = mixC([255, 190, 98], [255, 124, 60], sunT);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      // soft light bodies down the water column
      const nB = 5;
      for (let k = 0; k < nB; k++) {
        const fr = k / (nB - 1);
        const yy = hyC + 7 + fr * (215 - 75 * sunT);
        const hw = 17 + fr * 42;
        const hh = 26 + fr * 44;
        const a = refl * (0.36 - fr * 0.21) * (0.55 + 0.45 * (1 - sunT * 0.45));
        if (a <= 0.004) continue;
        ctx.save();
        ctx.translate(SUN.x, yy);
        ctx.scale(1, hh / hw);
        const gr = ctx.createRadialGradient(0, 0, 2, 0, 0, hw);
        gr.addColorStop(0, rgb(rc, a));
        gr.addColorStop(0.5, rgb(rc, a * 0.5));
        gr.addColorStop(1, rgb(rc, 0));
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(0, 0, hw, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      // sparkling sun path, clipped to a perspective funnel
      ctx.save();
      corridor(hyC - 1, 250 + 95 * (1 - sunT), 8, 50, 1.3, 10);
      ctx.clip();
      ctx.globalCompositeOperation = 'screen';
      const sp = S.patterns.glintWarm;
      const drift = fract(t * 11 / 256) * 256;
      ctx.globalAlpha = refl * 0.92;
      fillPattern(sp, SUN.x - 80, hyC - 4, SUN.x + 80, hyC + 380, 0.82, 1.25, -drift, fract(t * 3.4 / 256) * 256);
      if (!low) {
        ctx.globalAlpha = refl * 0.5;
        fillPattern(sp, SUN.x - 80, hyC - 4, SUN.x + 80, hyC + 380, 1.18, 1.68, fract(t * 7.2 / 256) * 256, 128 + fract(t * 2.1 / 256) * 256);
      }
      ctx.restore();
      ctx.restore();
    }

    // --- Cool / ambient micro-wave glints ---
    const broadA = glintW * (0.26 - 0.11 * nightW);
    if (broadA > 0.004) {
      const pat = nightW > 0.65 ? S.patterns.glintNight : S.patterns.glintCool;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = broadA;
      fillPattern(pat, -30, 542, ART_W + 30, SHORE_MAX + 10, 1.05, 1.38, fract(t * 6.2 / 256) * 256, fract(t * 2.2 / 256) * 256);
      if (!low) {
        ctx.globalAlpha = broadA * 0.55;
        fillPattern(nightW > 0.65 ? S.patterns.glintCool : S.patterns.glintNight, -30, 542, ART_W + 30, SHORE_MAX + 10, 1.55, 1.95, fract(t * 4.1 / 256 + 0.4) * 256, fract(t * 1.5 / 256 + 0.3) * 256);
      }
      ctx.restore();
    }
    // Subtle warm micro-glints on the water during the golden hour
    {
      const gw = smooth(0.015, 0.12, p) * (1 - smooth(0.3, 0.46, p));
      if (gw > 0.004) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = gw * 0.3;
        fillPattern(S.patterns.glintWarm, -30, 544, ART_W + 30, SHORE_MAX + 10, 1.25, 1.7, fract(t * 5.5 / 256) * 256, fract(t * 2.0 / 256) * 256);
        ctx.restore();
      }
    }
    // Cool center sheen along the twilight arch (subtle in blue hour, tender at night)
    {
      const sheenA = smooth(0.34, 0.64, p) * (0.4 - 0.2 * nightW);
      if (sheenA > 0.004) {
        ctx.save();
        corridor(horAt(SUN.x) - 1, 260, 11, 62, 1.25, 8);
        ctx.clip();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = sheenA;
        fillPattern(nightW > 0.6 ? S.patterns.glintNight : S.patterns.glintCool, SUN.x - 90, 520, SUN.x + 90, 820, 0.95, 1.45, fract(t * 5.0 / 256 + 0.2) * 256, fract(t * 1.8 / 256) * 256);
        ctx.restore();
      }
    }

    // --- Breaking crest: advancing froth band ---
    {
      const foamStrength = phaseColor(p, [1.0], [0.95], [0.72], [0.34])[0];
      const driftX = fract(t * 7.5 / 256) * 256;
      const driftY = fract(t * 2.2 / 96) * 96;
      const nPts = 62;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.beginPath();
      for (let i = 0; i <= nPts; i++) {
        const x = -16 + (ART_W + 32) * (i / nPts);
        const u = fract(t / 8.8 + (x / ART_W) * 0.22 + 0.11);
        const pulse = Math.pow(Math.sin(Math.PI * u), 1.25);
        const y = crestAt(x) + 5.5 * pulse - 1.2 + 1.4 * Math.sin(x * 0.013 + t * 0.5);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let i = nPts; i >= 0; i--) {
        const x = -16 + (ART_W + 32) * (i / nPts);
        const u = fract(t / 8.8 + (x / ART_W) * 0.22 + 0.11);
        const pulse = Math.pow(Math.sin(Math.PI * u), 1.25);
        const thick = 5 + 6.5 * pulse + 1.4 * Math.sin(x * 0.024 - t * 0.8 + 1.2);
        ctx.lineTo(x, crestAt(x) + 5.5 * pulse - 1.2 + 1.4 * Math.sin(x * 0.013 + t * 0.5) + thick);
      }
      ctx.closePath();
      ctx.clip();
      ctx.globalAlpha = 0.62 * foamStrength;
      fillPattern(S.patterns.foam, -20, 630, ART_W + 20, 716, 1.0, 0.95, -driftX, driftY);
      ctx.restore();

      // thin soft leading edge
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.beginPath();
      for (let i = 0; i <= nPts; i++) {
        const x = -16 + (ART_W + 32) * (i / nPts);
        const u = fract(t / 8.8 + (x / ART_W) * 0.22 + 0.11);
        const pulse = Math.pow(Math.sin(Math.PI * u), 1.25);
        const y = crestAt(x) + 5.5 * pulse - 0.7 + 1.4 * Math.sin(x * 0.013 + t * 0.5);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgb(foamTint, 0.15 * foamStrength);
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore(); // water clip

    // ======================= SWASH (advance / recede) =======================
    {
      const tint = phaseColor(p, [238, 168, 122], [226, 144, 110], [92, 124, 174], [34, 56, 98]);
      const foamStrength = phaseColor(p, [1.0], [0.95], [0.74], [0.38])[0];
      const SW_RATE = 1 / 11.2;
      const swash = (x) => {
        const u = fract(t * SW_RATE + (x / ART_W) * 0.34 + 0.1);
        let adv;
        if (u < 0.4) { const r = u / 0.4; adv = 1 - Math.pow(1 - r, 2.2); }
        else { const r = (u - 0.4) / 0.6; adv = Math.pow(1 - r, 1.7); }
        const amp = 17 + 6 * Math.sin(x * 0.0068 + 0.8) + 2.5 * Math.sin(x * 0.017 + 2);
        const presence = smooth(0, 0.04, u) * (1 - smooth(0.86, 1, u));
        return { edge: shoreAt(x) + amp * adv, adv, presence, u };
      };
      const step = low ? 26 : 17;
      const xEnd = ART_W + 16;

      // translucent water film sliding over the wet sand (soft seaward fade, no hard band)
      ctx.save();
      const gTop = 640, gBot = 876;
      const sg = ctx.createLinearGradient(0, gTop, 0, gBot);
      sg.addColorStop(0, rgb(tint, 0));
      sg.addColorStop(0.32, rgb(tint, 0.05));
      sg.addColorStop(0.68, rgb(tint, 0.17));
      sg.addColorStop(1, rgb(tint, 0.3));
      ctx.fillStyle = sg;
      ctx.beginPath();
      for (let x = -16; x <= xEnd; x += step) {
        const y = shoreAt(x) - 72;
        if (x === -16) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let x = xEnd; x >= -16; x -= step) {
        const y = swash(x).edge + 1.2;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // lacy foam trail along the moving edge
      const driftX = fract(t * 9 / 256) * 256;
      const driftY = fract(t * 2.6 / 96) * 96;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.beginPath();
      for (let x = -16; x <= xEnd; x += step) {
        const s = swash(x);
        const thick = 1.0 + 4.6 * s.presence + 1.2 * Math.sin(x * 0.03 + t * 0.8);
        const y = s.edge - thick;
        if (x === -16) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let x = xEnd; x >= -16; x -= step) {
        const y = swash(x).edge + 1.1;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.clip();
      ctx.globalAlpha = 0.6 * foamStrength;
      fillPattern(S.patterns.foam, -20, 730, ART_W + 20, 880, 0.92, 0.86, -driftX, driftY + 22);
      ctx.restore();

      // whisper of a leading edge line (kept fragile to avoid a vector look)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.beginPath();
      for (let x = -16; x <= xEnd; x += step) {
        const y = swash(x).edge + 0.4;
        if (x === -16) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgb(foamTint, 0.085 * foamStrength);
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.strokeStyle = rgb(foamTint, 0.07 * foamStrength);
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // art-space transform

    // ======================= LENS: vignette + fine grain =======================
    {
      const vg = ctx.createRadialGradient(w * 0.5, h * 0.465, Math.min(w, h) * 0.3, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.58);
      vg.addColorStop(0, 'rgba(2,5,12,0)');
      vg.addColorStop(0.62, `rgba(3,6,14,${0.035 + 0.08 * nightW})`);
      vg.addColorStop(1, `rgba(2,4,10,${0.22 + 0.14 * nightW})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);

      if (!low) {
        const frame = Math.floor(t * 12);
        const ox = ((frame * 37 + 11) % 128), oy = ((frame * 71 + 23) % 128);
        ctx.save();
        ctx.globalCompositeOperation = 'overlay';
        ctx.globalAlpha = 0.055;
        ctx.translate(ox, oy);
        ctx.fillStyle = S.patterns.grain;
        ctx.fillRect(-ox, -oy, w + ox, h + oy);
        ctx.restore();
      }
    }
    ctx.restore(); // outer save
  }

  // Minimal graceful fallback if pixel access is unavailable (e.g. tainted canvas).
  function drawFallback(ctx, f) {
    const p = clamp(typeof f.progress === 'number' ? f.progress : 0);
    const w = f.w, h = f.h;
    const nightW = smooth(0.36, 1, p);
    // cover the photographed sun with its local halo color, then tint with photometric overlays
    const kx = f.rect.w / ART_W, ky = f.rect.h / ART_H;
    const sx = f.rect.x + SUN.x * kx, sy = f.rect.y + SUN.y * ky;
    const r = 26 * kx;
    const pg = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
    pg.addColorStop(0, 'rgba(251,146,52,0.96)');
    pg.addColorStop(0.6, 'rgba(251,146,52,0.82)');
    pg.addColorStop(1, 'rgba(251,146,52,0)');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${255 - 190 * nightW | 0},${255 - 140 * nightW | 0},${255 - 20 * nightW | 0})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    if (nightW > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(30,70,150,${0.18 * nightW})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (S) {
      for (const c of S.canvases) { try { c.width = 0; c.height = 0; } catch (e) { /* ignore */ } }
      S = null;
    }
  }

  return { draw, dispose };
}

export default { create };
