/*
 * 《可能存在的读者》环境声与钢琴引擎
 * 纯原生 Web Audio 合成，无采样、无网络请求、无外部依赖。
 * 唯一导出：createSound()
 */

const SCENE_IDS = new Set(['cover', 'field', 'lane', 'sea', 'room', 'lamp', 'letter']);
const EFFECT_IDS = new Set(['paper', 'foil', 'step', 'train', 'switch', 'wind']);
const PIANO_MIN = 48;
const PIANO_MAX = 84;
const MAX_PIANO_ACTIVE = 16;
const MAX_PIANO_TOTAL = 24;
const MAX_FX_VOICES = 8;
const SCENE_FADE_IN = 2.4;
const SCENE_FADE_OUT = 1.05;

const SCENE_LEVEL = {
  cover: 0.94, field: 0.96, lane: 0.94, sea: 0.98, room: 0.9, lamp: 0.94, letter: 0.9
};

const MIX = {
  cover:  { sceneDry: 0.94, sceneWet: 0.24, pianoDry: 0.86, pianoWet: 0.36, fxWet: 0.30 },
  field:  { sceneDry: 0.96, sceneWet: 0.18, pianoDry: 0.82, pianoWet: 0.34, fxWet: 0.28 },
  lane:   { sceneDry: 0.94, sceneWet: 0.28, pianoDry: 0.82, pianoWet: 0.38, fxWet: 0.32 },
  sea:    { sceneDry: 0.96, sceneWet: 0.20, pianoDry: 0.84, pianoWet: 0.36, fxWet: 0.28 },
  room:   { sceneDry: 0.88, sceneWet: 0.24, pianoDry: 1.08, pianoWet: 0.34, fxWet: 0.22 },
  lamp:   { sceneDry: 0.94, sceneWet: 0.22, pianoDry: 0.84, pianoWet: 0.38, fxWet: 0.28 },
  letter: { sceneDry: 0.90, sceneWet: 0.28, pianoDry: 0.82, pianoWet: 0.42, fxWet: 0.32 }
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function clamp01(v, fallback = 0) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? clamp(n, 0, 1) : fallback;
}

function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(a, b) {
  return a + Math.random() * (b - a);
}

function safeStop(source) {
  try { source.stop(); } catch (_) { /* already stopped */ }
}

/* ---------- AudioParam helpers ---------- */

function holdParam(param, ctx, now) {
  const t = Math.max(now, ctx.currentTime);
  try {
    if (typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(t);
      return;
    }
  } catch (_) { /* fall through */ }
  const v = param.value;
  try {
    param.cancelScheduledValues(t);
    param.setValueAtTime(v, t);
  } catch (_) { /* ignore */ }
}

function rampParam(param, target, seconds, ctx, now = ctx.currentTime) {
  try {
    const t = Math.max(now, ctx.currentTime);
    holdParam(param, ctx, t);
    if (!(seconds > 0)) param.setValueAtTime(target, t);
    else param.linearRampToValueAtTime(target, t + seconds);
  } catch (_) {
    try { param.value = target; } catch (__) { /* ignore */ }
  }
}

function glideParam(param, target, tau, ctx, now = ctx.currentTime) {
  try {
    const t = Math.max(now, ctx.currentTime);
    holdParam(param, ctx, t);
    param.setTargetAtTime(target, t, Math.max(0.01, tau));
  } catch (_) {
    try { param.value = target; } catch (__) { /* ignore */ }
  }
}

function setParamNow(param, value, ctx) {
  try {
    const t = ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setValueAtTime(value, t);
  } catch (_) {
    try { param.value = value; } catch (__) { /* ignore */ }
  }
}

/* ---------- Procedural buffers ---------- */

function createNoiseBuffers(ctx) {
  const sr = ctx.sampleRate || 44100;
  const len = Math.floor(sr * 4);
  const white = ctx.createBuffer(2, len, sr);
  const pink = ctx.createBuffer(2, len, sr);
  const brown = ctx.createBuffer(2, len, sr);

  for (let ch = 0; ch < 2; ch++) {
    const wData = white.getChannelData(ch);
    const pData = pink.getChannelData(ch);
    const bData = brown.getChannelData(ch);
    const rng = mulberry32(1013 + ch * 7919);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
    for (let i = 0; i < len; i++) {
      const n = rng() * 2 - 1;
      wData[i] = n * 0.72;

      b0 = 0.99886 * b0 + n * 0.0555179;
      b1 = 0.99332 * b1 + n * 0.0750759;
      b2 = 0.969 * b2 + n * 0.153852;
      b3 = 0.8665 * b3 + n * 0.3104856;
      b4 = 0.55 * b4 + n * 0.5329522;
      b5 = -0.7616 * b5 - n * 0.016898;
      const p = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + n * 0.5362) * 0.11;
      b6 = n * 0.115926;
      pData[i] = clamp(p * 1.55, -1, 1);

      br = (br + 0.02 * n) / 1.02;
      bData[i] = clamp(br * 6.2, -1, 1);
    }
  }
  return { white, pink, brown };
}

function createImpulse(ctx) {
  const sr = ctx.sampleRate || 44100;
  const seconds = 3.1;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    const rng = mulberry32(4242 + ch * 1777);
    let low = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const w = rng() * 2 - 1;
      // 混响尾音高频随时间变暗，前 12ms 渐入，避免硬起音
      low += (w - low) * (0.52 - 0.4 * t);
      const env = Math.pow(1 - t, 2.7) * (1 - Math.exp(-i / (sr * 0.012)));
      data[i] = low * env;
    }
    // 稀疏的早期反射，给房间一点方向感
    const taps = [[0.011 + ch * 0.003, 0.34], [0.023 + ch * 0.005, 0.2], [0.041 - ch * 0.004, 0.13]];
    for (const [sec, amp] of taps) {
      const idx = Math.floor(sec * sr);
      if (idx < len) data[idx] += (ch ? -1 : 1) * amp;
    }
  }
  return buf;
}

/* ---------- Node helpers (work on Scene, FxVoice and transient trackers) ---------- */

function makeGain(t, value = 1) {
  const n = t.ctx.createGain();
  n.gain.value = value;
  t.n(n);
  return n;
}

function makeFilter(t, type, freq, q = 0.7, gainDb = 0) {
  const n = t.ctx.createBiquadFilter();
  n.type = type;
  n.frequency.value = freq;
  n.Q.value = q;
  if (gainDb) n.gain.value = gainDb;
  t.n(n);
  return n;
}

function makeOsc(t, type, freq, detune = 0) {
  const n = t.ctx.createOscillator();
  n.type = type;
  n.frequency.value = freq;
  n.detune.value = detune;
  t.n(n);
  t.s(n);
  return n;
}

function makeNoise(t, type = 'white') {
  const n = t.ctx.createBufferSource();
  n.buffer = t.engine.graph.noise[type];
  n.loop = true;
  t.n(n);
  t.s(n);
  return n;
}

function makeBurstSrc(t, type = 'white') {
  const n = t.ctx.createBufferSource();
  n.buffer = t.engine.graph.noise[type];
  n.loop = false;
  t.n(n);
  t.s(n);
  return n;
}

function makePan(t, pan = 0) {
  const n = t.ctx.createStereoPanner();
  n.pan.value = clamp(pan, -1, 1);
  t.n(n);
  return n;
}

/** Slow sinusoidal modulation of an AudioParam. base (optional) overrides the starting value. */
function modParam(t, param, { rate, depth, base, phase = 0 }) {
  if (typeof base === 'number') param.value = base;
  const o = makeOsc(t, 'sine', rate);
  const g = makeGain(t, depth);
  o.connect(g);
  g.connect(param);
  o.start(t.ctx.currentTime + phase);
  return o;
}

/** Looping filtered noise layer feeding `dest` (defaults to t.out). */
function noiseChain(t, type, specs, gainValue, panValue = 0, dest = null) {
  const src = makeNoise(t, type);
  let node = src;
  const filters = [];
  for (const spec of specs) {
    const f = makeFilter(t, spec[0], spec[1], spec[2] === undefined ? 0.7 : spec[2], spec[3] || 0);
    node.connect(f);
    node = f;
    filters.push(f);
  }
  const p = makePan(t, panValue);
  const g = makeGain(t, gainValue);
  node.connect(p);
  p.connect(g);
  g.connect(dest || t.out);
  src.start(t.ctx.currentTime, Math.random() * 3.4);
  return { src, filters, pan: p, gain: g };
}

/** Short enveloped filtered-noise burst. */
function burst(t, o) {
  const now = t.ctx.currentTime;
  const t0 = Math.max(o.time === undefined ? now : o.time, now + 0.001);
  const attack = Math.max(0.001, o.attack === undefined ? 0.005 : o.attack);
  const hold = Math.max(0, o.hold || 0);
  const decay = Math.max(0.008, o.decay === undefined ? 0.08 : o.decay);
  const end = t0 + attack + hold + decay;
  const dest = o.dest || t.out;
  const src = makeBurstSrc(t, o.type || 'white');
  if (o.rate && o.rate !== 1) src.playbackRate.value = o.rate;
  let node = src;
  for (const spec of (o.filter || [])) {
    const f = makeFilter(t, spec[0], spec[1], spec[2] === undefined ? 0.7 : spec[2], spec[3] || 0);
    node.connect(f);
    node = f;
  }
  const p = makePan(t, o.pan || 0);
  const g = makeGain(t, 0.0001);
  node.connect(p);
  p.connect(g);
  g.connect(dest);
  const peak = Math.max(0.00025, o.gain === undefined ? 0.05 : o.gain);
  const bufDur = src.buffer.duration;
  const off = o.offset !== undefined ? o.offset : Math.random() * Math.max(0.01, bufDur - (end - t0) - 0.08);
  src.start(t0, off % Math.max(0.01, bufDur - 0.05));
  src.stop(end + 0.06);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  if (hold > 0) g.gain.setValueAtTime(peak, t0 + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  return { src, pan: p, gain: g };
}

/** Filtered noise layer with scheduled gain and filter sweeps. */
function sweepNoiseLayer(t, o) {
  const now = t.ctx.currentTime + 0.035;
  const dur = o.dur || 5;
  const src = makeNoise(t, o.type || 'pink');
  let node = src;
  const filters = [];
  for (const spec of (o.filters || [])) {
    const f = makeFilter(t, spec[0], spec[1], spec[2] === undefined ? 0.7 : spec[2], spec[3] || 0);
    node.connect(f);
    node = f;
    filters.push(f);
  }
  const p = makePan(t, o.panFrom || 0);
  const g = makeGain(t, 0.0001);
  node.connect(p);
  p.connect(g);
  g.connect(t.out);
  p.pan.setValueAtTime(clamp(o.panFrom || 0, -1, 1), now);
  p.pan.linearRampToValueAtTime(clamp(o.panTo === undefined ? (o.panFrom || 0) : o.panTo, -1, 1), now + dur);
  g.gain.setValueAtTime(0.0001, now);
  for (const [time, value] of (o.gainKeys || [])) {
    g.gain.linearRampToValueAtTime(Math.max(0.0001, value), now + time);
  }
  if (o.freqKeys && o.freqKeys.length && filters[o.freqFilter || 0]) {
    const f = filters[o.freqFilter || 0];
    f.frequency.setValueAtTime(Math.max(20, o.freqKeys[0][1]), now);
    for (const [time, value] of o.freqKeys) {
      f.frequency.linearRampToValueAtTime(Math.max(20, value), now + time);
    }
  }
  src.start(now, o.offset === undefined ? Math.random() * 2.5 : o.offset);
  src.stop(now + dur + 0.1);
  return { src, filters, pan: p, gain: g };
}

/* ---------- Birds, crickets, water drops ---------- */

function addChirp(t, start, dur, f0, f1, f2, peak, pan, cutoff) {
  const o = makeOsc(t, 'sine', f0);
  const g = makeGain(t, 0.0001);
  const lp = makeFilter(t, 'lowpass', cutoff, 0.6);
  const p = makePan(t, pan);
  o.connect(g);
  g.connect(lp);
  lp.connect(p);
  p.connect(t.out);
  const f = o.frequency;
  f.setValueAtTime(Math.max(40, f0), start);
  if (f2) {
    f.exponentialRampToValueAtTime(Math.max(40, f1), start + dur * 0.55);
    f.exponentialRampToValueAtTime(Math.max(40, f2), start + dur);
  } else {
    f.exponentialRampToValueAtTime(Math.max(40, f1), start + dur);
  }
  const a = Math.min(dur * 0.28, 0.02);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0003, peak), start + a);
  g.gain.setValueAtTime(Math.max(0.0003, peak), start + dur * 0.55);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.start(start);
  o.stop(start + dur + 0.025);
  return start + dur;
}

function soundBird(t, kind, { gain = 0.02, pan = 0, cutoff = 5000, delay = 0 } = {}) {
  const base = t.ctx.currentTime + 0.025 + delay;
  const g = gain * randRange(0.85, 1.15);
  const p = clamp(pan, -0.95, 0.95);
  let cur = base;

  if (kind === 'trill') {
    const n = 5 + Math.floor(Math.random() * 4);
    const up = Math.random() < 0.5;
    const lo = randRange(2900, 3400), hi = lo * randRange(1.16, 1.32);
    for (let i = 0; i < n; i++) {
      const a = up ? (i % 2 ? hi : lo) : (i % 2 ? lo : hi);
      const d = randRange(0.036, 0.056);
      addChirp(t, cur, d, a, a * randRange(0.95, 1.06), null, g * randRange(0.6, 0.95), p + randRange(-0.05, 0.05), cutoff);
      cur += d + randRange(0.014, 0.024);
    }
  } else if (kind === 'whistle') {
    const f = randRange(2100, 2500);
    const d1 = randRange(0.18, 0.25);
    addChirp(t, cur, d1, f, f * 1.1, null, g, p, cutoff);
    cur += d1 + randRange(0.07, 0.11);
    const f2 = f * randRange(1.18, 1.32);
    const d2 = randRange(0.2, 0.28);
    addChirp(t, cur, d2, f2, f2 * 1.04, f * 0.92, g * 0.86, p, cutoff);
  } else if (kind === 'sparrow') {
    const n = 2 + Math.floor(Math.random() * 3);
    const f = randRange(3500, 4400);
    for (let i = 0; i < n; i++) {
      const d = randRange(0.055, 0.085);
      addChirp(t, cur, d, f * randRange(0.95, 1.05), f * 1.12, f * randRange(0.72, 0.82), g * randRange(0.65, 0.9), p + randRange(-0.06, 0.06), cutoff);
      cur += d + randRange(0.07, 0.115);
    }
  } else if (kind === 'warbler') {
    const n = 3 + Math.floor(Math.random() * 3);
    let f = randRange(2300, 3100);
    for (let i = 0; i < n; i++) {
      const d = randRange(0.065, 0.125);
      const fA = f * randRange(0.9, 1.08);
      const fB = fA * randRange(1.1, 1.3);
      const fC = Math.random() < 0.55 ? fB * randRange(0.76, 0.92) : null;
      addChirp(t, cur, d, fA, fB, fC, g * randRange(0.72, 0.96), p + randRange(-0.05, 0.05), cutoff);
      cur += d + randRange(0.035, 0.085);
      f = randRange(2300, 3400);
    }
  } else if (kind === 'dusk') {
    const f = randRange(1650, 1950);
    const d1 = randRange(0.24, 0.32);
    addChirp(t, cur, d1, f, f * 0.96, f * 0.86, g, p, cutoff);
    cur += d1 + randRange(0.13, 0.2);
    const d2 = randRange(0.26, 0.36);
    addChirp(t, cur, d2, f * 0.9, f * 0.84, f * 0.72, g * 0.8, p + randRange(-0.06, 0.06), cutoff);
  } else { // tweet
    const n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) {
      const d = randRange(0.09, 0.16);
      const f0 = randRange(2700, 3500);
      const f1 = f0 * randRange(1.12, 1.28);
      const f2 = Math.random() < 0.6 ? f0 * randRange(0.82, 0.95) : null;
      addChirp(t, cur, d, f0, f1, f2, g * randRange(0.78, 1), p + randRange(-0.05, 0.05), cutoff);
      cur += d + randRange(0.055, 0.1);
    }
  }
  return cur - base;
}

function soundCricket(t, { gain = 0.02, pan = 0, freq = 3800, pulses = 0 } = {}) {
  const now = t.ctx.currentTime + 0.02;
  const n = pulses || (4 + Math.floor(Math.random() * 3));
  const pulse = randRange(0.015, 0.022);
  const gap = randRange(0.017, 0.025);
  const o = makeOsc(t, 'sine', freq);
  const g = makeGain(t, 0.0001);
  const lp = makeFilter(t, 'lowpass', 5600, 0.5);
  const p = makePan(t, pan);
  o.connect(g);
  g.connect(lp);
  lp.connect(p);
  p.connect(t.out);
  let time = now;
  for (let i = 0; i < n; i++) {
    const a = gain * (0.55 + 0.45 * Math.sin(Math.PI * (i + 0.5) / n));
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, a), time + pulse * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, time + pulse);
    time += pulse + gap;
  }
  o.start(now);
  o.stop(time + 0.05);
  return time - now + 0.06;
}

function soundDrip(t, { gain = 0.042, pan = 0, pitch = 1, delay = 0 } = {}) {
  const now = t.ctx.currentTime + 0.02 + delay;
  const base = (470 + Math.random() * 260) * pitch * randRange(0.92, 1.08);
  const end = base * randRange(1.85, 2.35);
  const dur = randRange(0.11, 0.18);
  const o = makeOsc(t, 'sine', base);
  const g = makeGain(t, 0.0001);
  const lp = makeFilter(t, 'lowpass', 4800, 0.5);
  const p = makePan(t, pan);
  o.connect(g);
  g.connect(lp);
  lp.connect(p);
  p.connect(t.out);
  o.frequency.setValueAtTime(base, now);
  o.frequency.exponentialRampToValueAtTime(end, now + dur * 0.55);
  o.frequency.exponentialRampToValueAtTime(end * 0.93, now + dur);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0003, gain), now + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur * 2.05);

  const o2 = makeOsc(t, 'sine', end * 1.5);
  const g2 = makeGain(t, 0.0001);
  o2.connect(g2);
  g2.connect(lp);
  g2.gain.setValueAtTime(0.0001, now);
  g2.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * 0.28), now + 0.005);
  g2.gain.exponentialRampToValueAtTime(0.0001, now + dur * 1.2);

  o.start(now);
  o.stop(now + dur * 2.15 + 0.06);
  o2.start(now);
  o2.stop(now + dur * 1.3 + 0.06);

  burst(t, {
    time: now, type: 'white',
    filter: [['bandpass', 2450 * pitch, 1.2], ['lowpass', 6000, 0.5]],
    gain: Math.max(0.0004, gain * 0.12), attack: 0.004, decay: 0.035, pan: pan + 0.04
  });
  return 0.8 + delay;
}

/* ---------- One-shot effects ---------- */

function soundPaper(t, { scale = 1, pan = 0 } = {}) {
  const now = t.ctx.currentTime + 0.03;
  const s = scale;
  burst(t, {
    time: now, type: 'white',
    filter: [['highpass', 420, 0.6], ['bandpass', randRange(1400, 1900), 0.7], ['lowpass', 4700, 0.6]],
    gain: 0.085 * s, attack: 0.085, hold: 0.07, decay: 0.27, pan: clamp(pan - 0.14, -0.9, 0.9)
  });
  burst(t, {
    time: now + randRange(0.19, 0.27), type: 'pink',
    filter: [['highpass', 320, 0.6], ['bandpass', randRange(900, 1300), 0.85], ['lowpass', 3600, 0.6]],
    gain: 0.066 * s, attack: 0.11, hold: 0.08, decay: 0.32, pan: clamp(pan + 0.16, -0.9, 0.9)
  });
  for (let i = 0; i < 7; i++) {
    const at = now + randRange(0.03, 0.66);
    burst(t, {
      time: at, type: 'white',
      filter: [['highpass', 700, 0.6], ['bandpass', randRange(1300, 3400), randRange(1.2, 3.2)], ['lowpass', 5200, 0.6]],
      gain: randRange(0.016, 0.034) * s, attack: randRange(0.003, 0.009), decay: randRange(0.024, 0.065),
      pan: clamp(pan + randRange(-0.28, 0.28), -0.92, 0.92)
    });
  }
  return 0.98;
}

function soundFoil(t, { scale = 1, pan = 0 } = {}) {
  const now = t.ctx.currentTime + 0.03;
  const s = scale;
  burst(t, {
    time: now, type: 'white',
    filter: [['highpass', 1200, 0.6], ['bandpass', 2600, 0.8], ['lowpass', 7200, 0.6]],
    gain: 0.03 * s, attack: 0.06, hold: 0.02, decay: 0.2, pan: clamp(pan - 0.1, -0.9, 0.9)
  });
  burst(t, {
    time: now + 0.12, type: 'white',
    filter: [['highpass', 1000, 0.6], ['bandpass', 1850, 0.7], ['lowpass', 6500, 0.6]],
    gain: 0.022 * s, attack: 0.08, hold: 0.03, decay: 0.22, pan: clamp(pan + 0.12, -0.9, 0.9)
  });
  for (let i = 0; i < 14; i++) {
    const at = now + Math.random() * 0.72;
    burst(t, {
      time: at, type: 'white',
      filter: [['highpass', 1500, 0.6], ['bandpass', randRange(2700, 6300), randRange(3.5, 10)], ['lowpass', 7600, 0.6]],
      gain: randRange(0.011, 0.03) * s, attack: randRange(0.0015, 0.0035), decay: randRange(0.014, 0.045),
      pan: clamp(pan + randRange(-0.32, 0.32), -0.92, 0.92), rate: randRange(0.9, 1.15)
    });
  }
  return 1.08;
}

function soundStep(t, { scale = 1, pan = 0 } = {}) {
  const now = t.ctx.currentTime + 0.025;
  const s = scale;
  const dir = Math.random() < 0.5 ? -1 : 1;
  const p = clamp(pan + randRange(-0.18, 0.18), -0.85, 0.85);

  const o = makeOsc(t, 'sine', randRange(76, 92));
  const g = makeGain(t, 0.0001);
  const lp = makeFilter(t, 'lowpass', 400, 0.5);
  const pn = makePan(t, p);
  o.connect(g);
  g.connect(lp);
  lp.connect(pn);
  pn.connect(t.out);
  o.frequency.setValueAtTime(o.frequency.value, now);
  o.frequency.exponentialRampToValueAtTime(42, now + 0.12);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0003, 0.12 * s), now + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
  o.start(now);
  o.stop(now + 0.23);

  burst(t, {
    time: now, type: 'brown', filter: [['lowpass', 300, 0.7], ['highpass', 55, 0.5]],
    gain: 0.115 * s, attack: 0.006, decay: 0.14, pan: p
  });
  burst(t, {
    time: now + 0.012, type: 'white',
    filter: [['highpass', 850, 0.5], ['bandpass', randRange(1500, 2100), 1.1], ['lowpass', 4200, 0.6]],
    gain: 0.026 * s, attack: 0.004, decay: randRange(0.07, 0.11), pan: clamp(p + 0.06 * dir, -0.95, 0.95)
  });
  burst(t, {
    time: now + 0.06 + Math.random() * 0.03, type: 'white',
    filter: [['bandpass', randRange(800, 1300), 1.3], ['lowpass', 3200, 0.6]],
    gain: 0.017 * s, attack: 0.006, decay: 0.08, pan: clamp(p - 0.05 * dir, -0.95, 0.95)
  });
  return 0.44;
}

function soundSwitch(t, { scale = 1, pan = 0.04 } = {}) {
  const now = t.ctx.currentTime + 0.015;
  const s = scale;
  burst(t, {
    time: now, type: 'white', filter: [['highpass', 450, 0.5], ['bandpass', randRange(1650, 1950), 1.6], ['lowpass', 5200, 0.6]],
    gain: 0.15 * s, attack: 0.0012, decay: 0.022, pan
  });
  burst(t, {
    time: now + 0.011, type: 'white', filter: [['bandpass', randRange(1150, 1400), 1.4], ['lowpass', 4200, 0.6]],
    gain: 0.10 * s, attack: 0.0015, decay: 0.028, pan: pan - 0.03
  });
  burst(t, {
    time: now + 0.002, type: 'white', filter: [['bandpass', 3450, 2.2], ['lowpass', 6500, 0.5]],
    gain: 0.04 * s, attack: 0.0009, decay: 0.009, pan: pan + 0.02
  });
  const o = makeOsc(t, 'sine', 152);
  const g = makeGain(t, 0.0001);
  const p = makePan(t, pan);
  o.connect(g);
  g.connect(p);
  p.connect(t.out);
  o.frequency.setValueAtTime(152, now);
  o.frequency.exponentialRampToValueAtTime(86, now + 0.06);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0003, 0.072 * s), now + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
  o.start(now);
  o.stop(now + 0.13);
  return 0.4;
}

function soundTrain(t, { scale = 1, panFrom = -0.78, panTo = 0.78 } = {}) {
  const ctx = t.ctx;
  const now = ctx.currentTime + 0.05;
  const dur = 8.4;
  const s = scale;
  const passAt = (prog) => Math.sin(Math.PI * clamp(prog, 0.02, 0.98));

  // 低频车体隆隆声，横向缓慢驶过
  const rSrc = makeNoise(t, 'brown');
  const rLp = makeFilter(t, 'lowpass', 170, 0.7);
  const rHp = makeFilter(t, 'highpass', 38, 0.5);
  const rG = makeGain(t, 0.0001);
  const rP = makePan(t, panFrom);
  rSrc.connect(rLp); rLp.connect(rHp); rHp.connect(rG); rG.connect(rP); rP.connect(t.out);
  rP.pan.setValueAtTime(clamp(panFrom, -1, 1), now);
  rP.pan.linearRampToValueAtTime(clamp(panTo, -1, 1), now + dur);
  rG.gain.setValueAtTime(0.0001, now);
  rG.gain.linearRampToValueAtTime(0.115 * s, now + 2.7);
  rG.gain.linearRampToValueAtTime(0.135 * s, now + 4.1);
  rG.gain.linearRampToValueAtTime(0.0001, now + dur);
  rSrc.start(now, Math.random() * 2);
  rSrc.stop(now + dur + 0.12);

  const hOsc = makeOsc(t, 'triangle', 58);
  const hLp = makeFilter(t, 'lowpass', 130, 0.6);
  const hG = makeGain(t, 0.0001);
  hOsc.connect(hLp); hLp.connect(hG); hG.connect(rP);
  hOsc.frequency.setValueAtTime(60, now);
  hOsc.frequency.linearRampToValueAtTime(52, now + dur);
  hG.gain.setValueAtTime(0.0001, now);
  hG.gain.linearRampToValueAtTime(0.034 * s, now + 2.8);
  hG.gain.linearRampToValueAtTime(0.04 * s, now + 4.2);
  hG.gain.linearRampToValueAtTime(0.0001, now + dur);
  hOsc.start(now);
  hOsc.stop(now + dur + 0.12);

  // 远处的车轮“哐当—哐当”，成对、低通、由远及近再远
  let tp = 1.05;
  while (tp < dur - 1.7) {
    const prog = tp / dur;
    const pan = panFrom + (panTo - panFrom) * prog;
    const env = passAt(prog);
    for (let k = 0; k < 2; k++) {
      burst(t, {
        time: now + tp + k * 0.125, type: 'white',
        filter: [['bandpass', randRange(220, 270), 1.05], ['highpass', 100, 0.5], ['lowpass', 820, 0.6]],
        gain: (0.03 + 0.045 * env) * s * (k === 0 ? 1 : 0.68) * randRange(0.9, 1.1),
        attack: 0.006, hold: 0.008, decay: 0.055, pan: clamp(pan + randRange(-0.04, 0.04), -1, 1)
      });
    }
    tp += 0.72 + Math.random() * 0.06;
  }

  // 柔和的两音汽笛，只在远处隐约出现
  const hAt = now + 0.85;
  const hEnv = makeGain(t, 0.0001);
  const hLpf = makeFilter(t, 'lowpass', 760, 0.6);
  const hPan = makePan(t, clamp(panFrom + (panTo - panFrom) * 0.2, -1, 1));
  hLpf.connect(hEnv); hEnv.connect(hPan); hPan.connect(t.out);
  [311.13, 369.99].forEach((f, i) => {
    const o = makeOsc(t, 'triangle', f, i ? 4 : -4);
    const og = makeGain(t, 0.5);
    o.connect(og); og.connect(hLpf);
    o.start(hAt); o.stop(hAt + 1.98);
  });
  hEnv.gain.setValueAtTime(0.0001, hAt);
  hEnv.gain.linearRampToValueAtTime(0.048 * s, hAt + 0.32);
  hEnv.gain.setValueAtTime(0.048 * s, hAt + 0.78);
  hEnv.gain.linearRampToValueAtTime(0.0001, hAt + 1.78);

  return dur + 0.3;
}

function soundWind(t, { scale = 1 } = {}) {
  const s = scale;
  const dur = 5.4;
  sweepNoiseLayer(t, {
    type: 'pink', dur,
    filters: [['bandpass', 430, 0.9], ['lowpass', 2400, 0.6]],
    panFrom: -0.4, panTo: 0.3,
    gainKeys: [[0, 0.0001], [1.5, 0.14 * s], [2.6, 0.11 * s], [3.9, 0.05 * s], [dur, 0.0001]],
    freqKeys: [[0, 430], [1.5, 820], [2.7, 700], [dur, 460]],
    offset: 0.3
  });
  sweepNoiseLayer(t, {
    type: 'pink', dur: 5.25,
    filters: [['bandpass', 720, 1.5], ['lowpass', 2600, 0.6]],
    panFrom: 0.45, panTo: -0.15,
    gainKeys: [[0, 0.0001], [1.9, 0.075 * s], [3.0, 0.06 * s], [5.2, 0.0001]],
    freqKeys: [[0, 720], [2.0, 1080], [5.2, 640]],
    offset: 1.2
  });
  sweepNoiseLayer(t, {
    type: 'white', dur: 5.0,
    filters: [['highpass', 1500, 0.6], ['lowpass', 4600, 0.6]],
    panFrom: 0.1, panTo: -0.1,
    gainKeys: [[0, 0.0001], [2.2, 0.024 * s], [3.4, 0.018 * s], [5.0, 0.0001]],
    offset: 0.8
  });
  sweepNoiseLayer(t, {
    type: 'brown', dur,
    filters: [['lowpass', 170, 0.6]],
    panFrom: 0, panTo: 0,
    gainKeys: [[0, 0.0001], [1.8, 0.08 * s], [3.0, 0.055 * s], [dur, 0.0001]],
    offset: 1.6
  });
  return dur + 0.2;
}

/* ---------- FxVoice ---------- */

class FxVoice {
  constructor(engine, id) {
    this.engine = engine;
    this.ctx = engine.ctx;
    this.id = id;
    this.alive = true;
    this.nodes = new Set();
    this.sources = new Set();
    this.timers = new Set();
    this.out = this.ctx.createGain();
    this.out.gain.value = 1;
    this.nodes.add(this.out);
    this.out.connect(engine.graph.fxDry);
    this.out.connect(engine.graph.fxWet);
  }
  n(node) { this.nodes.add(node); return node; }
  s(src) { this.sources.add(src); this.nodes.add(src); return src; }
  later(ms, fn) {
    const id = setTimeout(() => {
      this.timers.delete(id);
      if (!this.alive) return;
      try { fn(); } catch (_) { /* ignore */ }
    }, Math.max(0, ms));
    this.timers.add(id);
    return id;
  }
  finish(seconds) {
    this.later(Math.max(60, seconds * 1000 + 140), () => this.dispose());
  }
  dispose() {
    if (!this.alive) return;
    this.alive = false;
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    for (const s of this.sources) safeStop(s);
    for (const n of this.nodes) { try { n.disconnect(); } catch (_) { /* ignore */ } }
    this.sources.clear();
    this.nodes.clear();
    const arr = this.engine.fxVoices;
    const i = arr.indexOf(this);
    if (i >= 0) arr.splice(i, 1);
  }
}

/* ---------- PianoVoice ---------- */

class PianoVoice {
  constructor(engine, midi, velocity) {
    this.engine = engine;
    this.ctx = engine.ctx;
    this.midi = midi;
    this.velocity = velocity;
    this.f0 = midiToFreq(midi);
    this.alive = true;
    this.released = false;
    this.nodes = new Set();
    this.sources = new Set();
    this.timer = null;
    this.t0 = this.ctx.currentTime + 0.006;
    this.maxHold = midi < 60 ? 15 : 12;
    this.build();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.alive) return;
      if (!this.released) this.release(0.22);
      else this.dispose();
    }, this.maxHold * 1000);
  }
  n(node) { this.nodes.add(node); return node; }
  s(src) { this.sources.add(src); this.nodes.add(src); return src; }

  build() {
    const ctx = this.ctx, g = this.engine.graph;
    const t0 = this.t0, vel = this.velocity, midi = this.midi, f0 = this.f0;
    const velGain = 0.21 * Math.pow(vel, 1.4);

    const sum = ctx.createGain();
    sum.gain.value = velGain;
    this.n(sum);
    const env = ctx.createGain();
    env.gain.value = 0.0001;
    this.n(env);
    this.env = env;

    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 185 + (midi - 48) * 1.25;
    body.Q.value = 0.9;
    body.gain.value = 2.0;
    this.n(body);

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = clamp(4200 + vel * 3200 + (midi - 48) * 28, 4200, 9500);
    tone.Q.value = 0.45;
    this.n(tone);

    const panNode = ctx.createStereoPanner();
    panNode.pan.value = clamp(((midi - 66) / 18) * 0.38, -0.4, 0.4);
    this.n(panNode);

    sum.connect(env);
    env.connect(body);
    body.connect(tone);
    tone.connect(panNode);
    panNode.connect(g.pianoDry);
    panNode.connect(g.pianoWet);

    const attack = 0.0045 + (1 - vel) * 0.004;
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(1, t0 + attack);

    // 泛音列：轻微非谐性、击弦点梳状凹陷、逐泛音加速衰减
    const partialCount = midi < 58 ? 10 : midi < 68 ? 8 : 6;
    const inharm = 0.00018 + (midi - 48) * 0.000011;
    const rolloff = 1.05 + 1.05 * (1 - vel);
    const parts = [];
    const maxFreq = Math.min(11000, (ctx.sampleRate || 48000) * 0.44);
    for (let n = 1; n <= partialCount; n++) {
      const fn = n * f0 * Math.sqrt(1 + inharm * n * n);
      if (fn > maxFreq) break;
      let a = Math.pow(n, -rolloff);
      a *= 0.6 + 0.4 * Math.abs(Math.sin(Math.PI * n * 0.13 + 0.2));
      parts.push({ n, fn, a });
    }
    let norm = 0;
    for (const p of parts) norm += p.a;
    if (!(norm > 0)) norm = 1;

    const baseTau = 5.4 * Math.pow(2, -(midi - 48) / 29) * (0.82 + 0.36 * vel);
    this.baseTau = baseTau;

    for (const p of parts) {
      const d = p.n - 1;
      const tau = baseTau / (1 + 0.22 * d + 0.045 * d * d);
      const strings = p.n <= 3 ? 2 : 1;
      const det = strings === 2
        ? [-randRange(1.1, 1.8), randRange(1.1, 1.8)]
        : [p.n <= 5 ? randRange(-0.7, 0.7) : 0];
      for (let k = 0; k < strings; k++) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = p.fn;
        osc.detune.value = det[k] + randRange(-0.25, 0.25);
        const pg = ctx.createGain();
        const amp = (p.a / norm) * (strings === 2 ? (k === 0 ? 0.56 : 0.5) : 1) * 0.94;
        const att = attack * randRange(0.88, 1.12);
        pg.gain.setValueAtTime(0.0001, t0);
        pg.gain.linearRampToValueAtTime(Math.max(0.0002, amp), t0 + att);
        pg.gain.setTargetAtTime(0.0001, t0 + att, tau);
        osc.connect(pg);
        pg.connect(sum);
        osc.start(t0);
        this.s(osc);
        this.n(pg);
      }
    }

    // 触键声：极短的琴槌/毡垫噪声，夹带一点木质低声
    const hammerAt = t0 + attack * 0.72;
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = g.noise.white;
    nSrc.loop = false;
    const nBp = ctx.createBiquadFilter();
    nBp.type = 'bandpass';
    nBp.frequency.value = 1350 + vel * 900 + Math.random() * 250;
    nBp.Q.value = 1.05;
    const nLp = ctx.createBiquadFilter();
    nLp.type = 'lowpass';
    nLp.frequency.value = 3900 + vel * 900;
    nLp.Q.value = 0.5;
    const nG = ctx.createGain();
    nG.gain.value = 0.0001;
    nSrc.connect(nBp);
    nBp.connect(nLp);
    nLp.connect(nG);
    nG.connect(sum);
    const keyAmt = 0.1 + 0.11 * vel;
    const keyDecay = randRange(0.026, 0.042);
    nG.gain.setValueAtTime(0.0001, hammerAt);
    nG.gain.exponentialRampToValueAtTime(keyAmt, hammerAt + 0.003);
    nG.gain.exponentialRampToValueAtTime(0.0001, hammerAt + 0.003 + keyDecay);
    nSrc.start(hammerAt, Math.random() * 2.5);
    nSrc.stop(hammerAt + 0.11);
    this.s(nSrc);
    this.n(nBp); this.n(nLp); this.n(nG);
  }

  release(tauOverride) {
    if (!this.alive || this.released) return;
    this.released = true;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const norm = (this.midi - 48) / 36;
    const tau = Math.max(0.02, tauOverride === undefined ? (0.245 - norm * 0.095) : tauOverride);
    try {
      const t = now;
      if (typeof this.env.gain.cancelAndHoldAtTime === 'function') {
        this.env.gain.cancelAndHoldAtTime(t);
      } else {
        const v = this.env.gain.value;
        this.env.gain.cancelScheduledValues(t);
        this.env.gain.setValueAtTime(v, t);
      }
      this.env.gain.setTargetAtTime(0.0001, t, tau);
    } catch (_) { /* ignore */ }
    const stopAt = now + tau * 7 + 0.12;
    for (const s of this.sources) {
      try { s.stop(stopAt); } catch (_) { /* ignore */ }
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.dispose();
    }, Math.max(40, (stopAt - now) * 1000 + 70));
  }

  dispose() {
    if (!this.alive) return;
    this.alive = false;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    for (const s of this.sources) safeStop(s);
    for (const n of this.nodes) { try { n.disconnect(); } catch (_) { /* ignore */ } }
    this.sources.clear();
    this.nodes.clear();
    const arr = this.engine.voices;
    const i = arr.indexOf(this);
    if (i >= 0) arr.splice(i, 1);
  }
}

/* ---------- Scene ---------- */

class Scene {
  constructor(engine, id, pos) {
    this.engine = engine;
    this.ctx = engine.ctx;
    this.id = id;
    this.pos = clamp01(pos, 0);
    this.alive = true;
    this.nodes = new Set();
    this.sources = new Set();
    this.timers = new Set();
    this.transients = new Set();
    this._cleanupTimer = null;
    this.extra = {};

    this.out = this.ctx.createGain();
    this.out.gain.value = 0;
    this.nodes.add(this.out);
    const mix = MIX[id] || MIX.cover;
    this.dry = makeGain(this, mix.sceneDry);
    this.wet = makeGain(this, mix.sceneWet);
    this.out.connect(this.dry);
    this.out.connect(this.wet);
    this.dry.connect(engine.graph.master);
    this.wet.connect(engine.graph.reverb);

    this.build();
    this.applyPosition(this.pos, true);
    this.startLoops();
    const now = this.ctx.currentTime;
    this.out.gain.setValueAtTime(0.0001, now);
    this.out.gain.linearRampToValueAtTime(SCENE_LEVEL[id] || 0.92, now + SCENE_FADE_IN);
  }

  n(node) { this.nodes.add(node); return node; }
  s(src) { this.sources.add(src); this.nodes.add(src); return src; }

  later(minMs, maxMs, fn) {
    if (!this.alive) return null;
    const delay = maxMs === undefined || maxMs === null ? minMs : minMs + Math.random() * (maxMs - minMs);
    const id = setTimeout(() => {
      this.timers.delete(id);
      if (!this.alive) return;
      const e = this.engine;
      if (!e.enabled || !e.ctx || e.destroyed) return;
      try { fn(); } catch (_) { /* never let a scheduled voice break the engine */ }
    }, Math.max(0, delay));
    this.timers.add(id);
    return id;
  }

  clearTimers() {
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
  }

  ephemeral(durationSec, build) {
    if (!this.alive) return;
    const ctx = this.ctx;
    const tr = {
      ctx, engine: this.engine, out: this.out, alive: true,
      nodes: new Set(), sources: new Set(),
      n(node) { this.nodes.add(node); return node; },
      s(src) { this.sources.add(src); this.nodes.add(src); return src; }
    };
    this.transients.add(tr);
    try { build(tr); } catch (_) { this._disposeTransient(tr); return; }
    const id = setTimeout(() => {
      this.timers.delete(id);
      this._disposeTransient(tr);
    }, Math.max(60, durationSec * 1000 + 110));
    this.timers.add(id);
  }

  _disposeTransient(tr) {
    if (!tr || !tr.alive) return;
    tr.alive = false;
    for (const s of tr.sources) safeStop(s);
    for (const n of tr.nodes) { try { n.disconnect(); } catch (_) { /* ignore */ } }
    tr.sources.clear();
    tr.nodes.clear();
    this.transients.delete(tr);
  }

  disposeNow() {
    this.alive = false;
    this.clearTimers();
    if (this._cleanupTimer) { clearTimeout(this._cleanupTimer); this._cleanupTimer = null; }
    for (const tr of Array.from(this.transients)) this._disposeTransient(tr);
    for (const s of this.sources) safeStop(s);
    for (const n of this.nodes) { try { n.disconnect(); } catch (_) { /* ignore */ } }
    this.sources.clear();
    this.nodes.clear();
    this.engine.allScenes.delete(this);
  }

  setP(param, value, immediate, tau = 0.95) {
    if (immediate) setParamNow(param, value, this.ctx);
    else glideParam(param, value, tau, this.ctx);
  }

  /** Small pad chord: oscillators -> lowpass -> gain. Returns the gain node. */
  makePad(dest, notes, padLevel, cutoff, lfoRate, lfoDepth) {
    const f = makeFilter(this, 'lowpass', cutoff, 0.5);
    const g = makeGain(this, padLevel);
    f.connect(g);
    g.connect(dest);
    const now = this.ctx.currentTime;
    notes.forEach(([freq, amp, type, det], i) => {
      const o = makeOsc(this, type || 'sine', freq, det || 0);
      const og = makeGain(this, amp);
      o.connect(og);
      og.connect(f);
      o.start(now + i * 0.045);
    });
    modParam(this, g.gain, { rate: lfoRate, depth: lfoDepth, phase: 0.7 });
    return { filter: f, gain: g };
  }

  build() {
    switch (this.id) {
      case 'cover': this._buildCover(); break;
      case 'field': this._buildField(); break;
      case 'lane': this._buildLane(); break;
      case 'sea': this._buildSea(); break;
      case 'room': this._buildRoom(); break;
      case 'lamp': this._buildLamp(); break;
      case 'letter': this._buildLetter(); break;
      default: this._buildCover();
    }
  }

  /* ===== cover: 昏黄书桌，窗外远树与风 ===== */
  _buildCover() {
    const warmG = makeGain(this, 1); warmG.connect(this.out); this.warmG = warmG;
    const windG = makeGain(this, 1); windG.connect(this.out); this.windG = windG;
    const treeG = makeGain(this, 1); treeG.connect(this.out); this.treeG = treeG;

    const room = noiseChain(this, 'brown', [['lowpass', 240, 0.6]], 0.085, 0, warmG);
    modParam(this, room.gain.gain, { rate: 0.067, depth: 0.016, phase: 0.3 });
    this.makePad(warmG, [
      [98, 0.044, 'sine', -3], [146.83, 0.026, 'sine', 4], [196, 0.014, 'triangle', 0]
    ], 0.38, 430, 0.05, 0.08);

    const wind = noiseChain(this, 'pink',
      [['highpass', 130, 0.6], ['bandpass', 480, 0.75], ['lowpass', 1900, 0.6]], 0.07, -0.1, windG);
    this.coverWindGain = wind.gain;
    this.coverWindFilter = wind.filters[1];
    modParam(this, wind.filters[1].detune, { rate: 0.073, depth: 190, phase: 0.4 });
    modParam(this, wind.gain.gain, { rate: 0.091, depth: 0.014, phase: 2.1 });
    modParam(this, wind.pan.pan, { rate: 0.043, depth: 0.22, phase: 0 });

    const tree1 = noiseChain(this, 'pink',
      [['highpass', 1100, 0.6], ['bandpass', 2300, 0.55], ['lowpass', 5200, 0.6]], 0.032, -0.55, treeG);
    this.coverTreeGain = tree1.gain;
    modParam(this, tree1.gain.gain, { rate: 0.11, depth: 0.012, phase: 0.7 });
    modParam(this, tree1.pan.pan, { rate: 0.061, depth: 0.18, phase: 0 });
    modParam(this, tree1.filters[1].detune, { rate: 0.08, depth: 150, phase: 1 });

    const tree2 = noiseChain(this, 'white',
      [['highpass', 1700, 0.6], ['lowpass', 4200, 0.55]], 0.017, 0.45, treeG);
    modParam(this, tree2.gain.gain, { rate: 0.083, depth: 0.008, phase: 2.3 });
    modParam(this, tree2.pan.pan, { rate: 0.052, depth: 0.22, phase: 1.5 });
  }

  _startCover() {
    this._coverGust();
    this._coverTrees();
  }

  _coverGust() {
    if (!this.alive) return;
    const ctx = this.ctx, now = ctx.currentTime + 0.08;
    glideParam(this.coverWindGain.gain, 0.078 + Math.random() * 0.03, 1.3, ctx, now);
    glideParam(this.coverWindFilter.frequency, 480 + Math.random() * 260, 1.2, ctx, now);
    this.later(2800, 4200, () => {
      if (!this.alive) return;
      const n = this.ctx.currentTime + 0.08;
      glideParam(this.coverWindGain.gain, 0.06, 1.5, this.ctx, n);
      glideParam(this.coverWindFilter.frequency, 440, 1.4, this.ctx, n);
      this.later(3600, 6500, () => this._coverGust());
    });
  }

  _coverTrees() {
    if (!this.alive) return;
    const now = this.ctx.currentTime + 0.08;
    glideParam(this.coverTreeGain.gain, 0.032 + Math.random() * 0.022, 1.5, this.ctx, now);
    this.later(2600, 4200, () => {
      if (!this.alive) return;
      glideParam(this.coverTreeGain.gain, 0.024, 1.7, this.ctx, this.ctx.currentTime + 0.08);
      this.later(3200, 6000, () => this._coverTrees());
    });
  }

  /* ===== field: 黄昏麦浪、虫鸣、远鸟 ===== */
  _buildField() {
    const wheatG = makeGain(this, 1); wheatG.connect(this.out); this.wheatG = wheatG;
    const insectG = makeGain(this, 1); insectG.connect(this.out); this.insectG = insectG;
    const birdG = makeGain(this, 1); birdG.connect(this.out); this.birdG = birdG;
    const airG = makeGain(this, 1); airG.connect(this.out); this.airG = airG;

    const w1 = noiseChain(this, 'pink',
      [['highpass', 220, 0.6], ['bandpass', 880, 0.6], ['lowpass', 3600, 0.6]], 0.055, -0.35, wheatG);
    modParam(this, w1.filters[1].detune, { rate: 0.083, depth: 260 });
    modParam(this, w1.gain.gain, { rate: 0.12, depth: 0.017, phase: 0.2 });
    modParam(this, w1.pan.pan, { rate: 0.057, depth: 0.32, phase: 0 });

    const w2 = noiseChain(this, 'pink',
      [['highpass', 260, 0.6], ['bandpass', 1350, 0.6], ['lowpass', 4200, 0.6]], 0.04, 0.4, wheatG);
    modParam(this, w2.filters[1].detune, { rate: 0.071, depth: 300, phase: 0.5 });
    modParam(this, w2.gain.gain, { rate: 0.096, depth: 0.014, phase: 1.7 });
    modParam(this, w2.pan.pan, { rate: 0.049, depth: 0.3, phase: 0.8 });

    const w3 = noiseChain(this, 'white',
      [['highpass', 2000, 0.6], ['lowpass', 5200, 0.6]], 0.017, 0, wheatG);
    modParam(this, w3.gain.gain, { rate: 0.17, depth: 0.008, phase: 0.4 });

    const air = noiseChain(this, 'brown', [['lowpass', 240, 0.6]], 0.06, 0, airG);
    modParam(this, air.gain.gain, { rate: 0.06, depth: 0.012, phase: 1 });

    const bed1 = noiseChain(this, 'white',
      [['bandpass', 4100, 9], ['lowpass', 5200, 0.5]], 0.0085, 0.15, insectG);
    modParam(this, bed1.gain.gain, { rate: 0.27, depth: 0.0032, phase: 0.2 });
    const bed2 = noiseChain(this, 'white',
      [['bandpass', 3350, 10], ['lowpass', 5200, 0.5]], 0.006, -0.35, insectG);
    modParam(this, bed2.gain.gain, { rate: 0.19, depth: 0.0024, phase: 1.4 });
  }

  _startField() {
    this._fieldCricket();
    this.later(700, 1300, () => this._fieldDistantCricket());
    this._fieldBird();
  }

  _fieldCricket() {
    if (!this.alive) return;
    const p = this.pos;
    const pan = randRange(-0.72, 0.72);
    const freq = randRange(3100, 4200);
    const gain = randRange(0.012, 0.024);
    this.ephemeral(0.6, (tr) => {
      soundCricket(tr, { gain, pan, freq, pulses: 3 + Math.floor(Math.random() * 4) });
    });
    const base = Math.max(480, 1400 - 620 * p);
    this.later(base, base * 2.2, () => this._fieldCricket());
  }

  _fieldDistantCricket() {
    if (!this.alive) return;
    const pan = randRange(-0.8, 0.8);
    const gain = randRange(0.007, 0.013);
    const freq = randRange(2900, 3800);
    this.ephemeral(0.7, (tr) => {
      soundCricket(tr, { gain, pan, freq, pulses: 3 + Math.floor(Math.random() * 4) });
    });
    this.later(2000, 4800, () => this._fieldDistantCricket());
  }

  _fieldBird() {
    if (!this.alive) return;
    if (this.pos < 0.86) {
      const pan = randRange(-0.6, 0.6);
      const gain = randRange(0.013, 0.023);
      this.ephemeral(1.9, (tr) => {
        soundBird(tr, 'dusk', { gain, pan, cutoff: 3600 });
      });
    }
    const base = 6500 + this.pos * 4000;
    this.later(base, base * 2.0, () => this._fieldBird());
  }

  /* ===== lane: 江南水声、水滴、远火车偶尔飘过 ===== */
  _buildLane() {
    const waterG = makeGain(this, 1); waterG.connect(this.out); this.waterG = waterG;
    const dripG = makeGain(this, 1); dripG.connect(this.out); this.dripG = dripG;
    const airG = makeGain(this, 1); airG.connect(this.out); this.airG = airG;

    const wA = noiseChain(this, 'pink',
      [['highpass', 380, 0.6], ['bandpass', 1250, 0.55], ['lowpass', 3600, 0.6]], 0.032, -0.25, waterG);
    modParam(this, wA.gain.gain, { rate: 0.13, depth: 0.007, phase: 0.3 });
    modParam(this, wA.filters[1].detune, { rate: 0.09, depth: 160 });

    const wB = noiseChain(this, 'pink',
      [['highpass', 120, 0.6], ['lowpass', 420, 0.6]], 0.036, 0.2, waterG);
    modParam(this, wB.gain.gain, { rate: 0.08, depth: 0.008, phase: 1.1 });

    const wC = noiseChain(this, 'white',
      [['bandpass', 2100, 1.5], ['lowpass', 4500, 0.6]], 0.013, 0.35, waterG);
    modParam(this, wC.filters[0].detune, { rate: 0.31, depth: 140 });
    modParam(this, wC.gain.gain, { rate: 0.41, depth: 0.0045, phase: 0.5 });

    const air = noiseChain(this, 'brown', [['lowpass', 220, 0.6]], 0.058, 0, airG);
    modParam(this, air.gain.gain, { rate: 0.055, depth: 0.011 });
  }

  _startLane() {
    this._laneDrip();
    this.later(9000, 21000, () => this._laneTrain());
  }

  _laneDrip() {
    if (!this.alive) return;
    const two = Math.random() < 0.3;
    const delay2 = two ? randRange(0.16, 0.4) : 0;
    const g1 = randRange(0.036, 0.064);
    const p1 = randRange(-0.68, 0.68);
    const pitch1 = randRange(0.86, 1.18);
    const g2 = randRange(0.022, 0.042);
    const p2 = randRange(-0.68, 0.68);
    const pitch2 = randRange(0.86, 1.18);
    this.ephemeral(0.95 + delay2, (tr) => {
      soundDrip(tr, { gain: g1, pan: p1, pitch: pitch1 });
      if (two) soundDrip(tr, { gain: g2, pan: p2, pitch: pitch2, delay: delay2 });
    });
    this.later(1500, 4300, () => this._laneDrip());
  }

  _laneTrain() {
    if (!this.alive) return;
    this.engine._spawnTrainFx(0.68, Math.random() < 0.5 ? -0.8 : 0.78, Math.random() < 0.5 ? 0.72 : -0.72);
    const next = 34000 + (1 - this.pos) * 8000;
    this.later(next, next + 22000, () => this._laneTrain());
  }

  /* ===== sea: 海浪周期呼吸、风与布料，时间渐晚 ===== */
  _buildSea() {
    const swellG = makeGain(this, 1); swellG.connect(this.out); this.swellG = swellG;
    const foamG = makeGain(this, 1); foamG.connect(this.out); this.foamG = foamG;
    const windG = makeGain(this, 0.68); windG.connect(this.out); this.seaWindG = windG;
    const clothG = makeGain(this, 1.08); clothG.connect(this.out); this.seaCloth = clothG;
    const nightG = makeGain(this, 0); nightG.connect(this.out); this.seaNight = nightG;

    const sL = noiseChain(this, 'pink',
      [['highpass', 90, 0.6], ['lowpass', 950, 0.6]], 0.022, -0.42, swellG);
    const sR = noiseChain(this, 'pink',
      [['highpass', 110, 0.6], ['lowpass', 820, 0.6]], 0.02, 0.42, swellG);
    modParam(this, sL.filters[1].detune, { rate: 0.052, depth: 140 });
    modParam(this, sR.filters[1].detune, { rate: 0.043, depth: 120, phase: 1 });

    const bed = noiseChain(this, 'brown',
      [['highpass', 55, 0.5], ['lowpass', 260, 0.6]], 0.055, 0, swellG);
    modParam(this, bed.gain.gain, { rate: 0.062, depth: 0.01, phase: 0.4 });

    const foam = noiseChain(this, 'white',
      [['highpass', 1650, 0.6], ['bandpass', 2800, 0.55], ['lowpass', 5600, 0.6]], 0.006, 0, foamG);
    modParam(this, foam.gain.gain, { rate: 0.071, depth: 0.002, phase: 0.2 });

    const wind = noiseChain(this, 'pink',
      [['highpass', 300, 0.6], ['bandpass', 620, 0.7], ['lowpass', 2400, 0.6]], 0.034, 0.3, windG);
    wind.pan.pan.value = 0.3;
    modParam(this, wind.gain.gain, { rate: 0.12, depth: 0.012, phase: 0.6 });
    modParam(this, wind.pan.pan, { rate: 0.06, depth: 0.2, phase: 0.1 });
    modParam(this, wind.filters[1].detune, { rate: 0.077, depth: 150, phase: 0.8 });

    const cloth = noiseChain(this, 'pink',
      [['highpass', 280, 0.6], ['bandpass', 720, 0.9], ['lowpass', 2400, 0.6]], 0.018, -0.25, clothG);
    modParam(this, cloth.gain.gain, { rate: 0.85, depth: 0.009, phase: 0.3 });
    modParam(this, cloth.gain.gain, { rate: 0.13, depth: 0.005, phase: 1.1 });

    const nightAir = noiseChain(this, 'pink',
      [['highpass', 2800, 0.6], ['lowpass', 6500, 0.6]], 0.018, 0.1, nightG);
    modParam(this, nightAir.gain.gain, { rate: 0.09, depth: 0.005, phase: 0.5 });
    const nightSea = noiseChain(this, 'brown',
      [['highpass', 45, 0.5], ['lowpass', 150, 0.6]], 0.045, 0, nightG);
    modParam(this, nightSea.gain.gain, { rate: 0.047, depth: 0.008, phase: 1.6 });

    this.sea = {
      swellLGain: sL.gain, swellRGain: sR.gain,
      swellLFilter: sL.filters[1], swellRFilter: sR.filters[1],
      foamGain: foam.gain, windFilter: wind.filters[1]
    };
  }

  _startSea() {
    this.later(300, 300, () => this._seaWave());
    this.later(2400, 3600, () => this._seaCloth());
  }

  _seaWave() {
    if (!this.alive) return;
    const ctx = this.ctx, sea = this.sea;
    const now = ctx.currentTime + 0.08;
    const p = this.pos;
    const period = 8.3 + p * 3.2 + randRange(-0.7, 0.7);
    const bright = 1 - 0.36 * p;
    const rise = period * 0.34;
    const fall = period * 0.52;
    const baseL = 0.02, baseR = 0.018;
    const peakL = 0.118 + Math.random() * 0.03;
    const peakR = 0.092 + Math.random() * 0.028;

    const gl = sea.swellLGain.gain;
    gl.cancelScheduledValues(now);
    gl.setValueAtTime(baseL, now);
    const peakTimeL = now + rise * 0.94;
    gl.linearRampToValueAtTime(peakL, peakTimeL);
    gl.linearRampToValueAtTime(baseL, peakTimeL + fall);

    const gr = sea.swellRGain.gain;
    gr.cancelScheduledValues(now);
    gr.setValueAtTime(baseR, now);
    const peakTimeR = now + rise * 1.07;
    gr.linearRampToValueAtTime(peakR, peakTimeR);
    gr.linearRampToValueAtTime(baseR, peakTimeR + fall);

    const fl = sea.swellLFilter.frequency;
    fl.cancelScheduledValues(now);
    fl.setValueAtTime(520 * bright, now);
    fl.linearRampToValueAtTime(1500 * bright, peakTimeL);
    fl.linearRampToValueAtTime(520 * bright, peakTimeL + fall);
    const fr = sea.swellRFilter.frequency;
    fr.cancelScheduledValues(now);
    fr.setValueAtTime(470 * bright, now);
    fr.linearRampToValueAtTime(1380 * bright, peakTimeR);
    fr.linearRampToValueAtTime(470 * bright, peakTimeR + fall);

    const fg = sea.foamGain.gain;
    fg.cancelScheduledValues(now);
    fg.setValueAtTime(0.006 * (0.8 + 0.2 * bright), now);
    fg.linearRampToValueAtTime((0.028 + Math.random() * 0.012) * bright, now + rise * 0.95);
    fg.linearRampToValueAtTime(0.006 * (0.8 + 0.2 * bright), peakTimeR + fall * 0.9);

    // 浪尖碎沫：每次潮涌一个短暂的白噪嘶声，左右略错开
    const wcAt = rise * 0.78;
    const peakA = (0.034 + Math.random() * 0.012) * bright;
    const peakB = (0.028 + Math.random() * 0.012) * bright;
    this.ephemeral(wcAt + 4.1, (tr) => {
      const t = ctx.currentTime;
      const mk = (atOff, pan, peakGain, dur) => {
        const t0 = t + atOff;
        const src = makeNoise(tr, 'white');
        const hp = makeFilter(tr, 'highpass', 1250 * bright, 0.6);
        const lp = makeFilter(tr, 'lowpass', 5600 * bright, 0.6);
        const pn = makePan(tr, pan);
        const g = makeGain(tr, 0.0001);
        src.connect(hp); hp.connect(lp); lp.connect(pn); pn.connect(g); g.connect(tr.out);
        pn.pan.setValueAtTime(pan, t0);
        pn.pan.linearRampToValueAtTime(clamp(pan + 0.25, -1, 1), t0 + dur);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(peakGain, t0 + 0.75);
        g.gain.setValueAtTime(peakGain, t0 + 1.0);
        g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
        src.start(t0, Math.random() * 2.5);
        src.stop(t0 + dur + 0.12);
      };
      mk(wcAt, -0.5, peakA, 3.7);
      mk(wcAt + 0.22, 0.48, peakB, 3.55);
    });

    this.later(period * 1000, period * 1000, () => this._seaWave());
  }

  _seaCloth() {
    if (!this.alive) return;
    const p = this.pos;
    if (p < 0.88 && Math.random() < 1 - p * 0.65) {
      const flaps = 2 + Math.floor(Math.random() * 3);
      const items = [];
      let at = 0.02;
      for (let i = 0; i < flaps; i++) {
        items.push({
          delay: at,
          gain: randRange(0.016, 0.032) * (1 - p * 0.45),
          pan: -0.22 + randRange(-0.18, 0.18),
          freq: randRange(600, 1080),
          attack: randRange(0.035, 0.055),
          hold: randRange(0.02, 0.05),
          decay: randRange(0.07, 0.14)
        });
        at += randRange(0.1, 0.24);
      }
      this.ephemeral(1.8, (tr) => {
        const base = tr.ctx.currentTime;
        for (const f of items) {
          burst(tr, {
            time: base + f.delay, type: 'pink',
            filter: [['highpass', 260, 0.6], ['bandpass', f.freq, 0.85], ['lowpass', 2500, 0.6]],
            gain: f.gain, attack: f.attack, hold: f.hold, decay: f.decay, pan: f.pan
          });
        }
      });
    }
    const base = 2800 + p * 2600;
    this.later(base, base * 1.6, () => this._seaCloth());
  }

  /* ===== room: 早晨窗外树声、室内空间、钢琴为主 ===== */
  _buildRoom() {
    const outsideG = makeGain(this, 1); outsideG.connect(this.out); this.roomOutside = outsideG;
    const roomG = makeGain(this, 1); roomG.connect(this.out); this.roomInside = roomG;
    const birdG = makeGain(this, 1); birdG.connect(this.out); this.roomBirdG = birdG;

    const room = noiseChain(this, 'brown', [['lowpass', 190, 0.6]], 0.06, 0, roomG);
    modParam(this, room.gain.gain, { rate: 0.065, depth: 0.012, phase: 0.4 });

    this.makePad(roomG, [
      [87.31, 0.03, 'sine', -4], [130.81, 0.02, 'sine', 5], [174.61, 0.012, 'sine', 0]
    ], 0.28, 380, 0.047, 0.06);

    const soft = noiseChain(this, 'pink',
      [['bandpass', 420, 0.6], ['lowpass', 1500, 0.6]], 0.016, 0.05, roomG);
    modParam(this, soft.gain.gain, { rate: 0.071, depth: 0.005 });

    const tL = noiseChain(this, 'pink',
      [['highpass', 650, 0.6], ['bandpass', 1900, 0.55], ['lowpass', 5000, 0.6]], 0.044, -0.55, outsideG);
    this.roomTreeL = tL.gain;
    modParam(this, tL.filters[1].detune, { rate: 0.077, depth: 160 });
    modParam(this, tL.gain.gain, { rate: 0.114, depth: 0.013, phase: 0.3 });
    modParam(this, tL.pan.pan, { rate: 0.058, depth: 0.16, phase: 0 });

    const tR = noiseChain(this, 'pink',
      [['highpass', 800, 0.6], ['bandpass', 2350, 0.55], ['lowpass', 5200, 0.6]], 0.035, 0.5, outsideG);
    this.roomTreeR = tR.gain;
    modParam(this, tR.filters[1].detune, { rate: 0.093, depth: 190, phase: 1 });
    modParam(this, tR.gain.gain, { rate: 0.086, depth: 0.011, phase: 2.0 });
    modParam(this, tR.pan.pan, { rate: 0.049, depth: 0.18, phase: 0.9 });

    const breeze = noiseChain(this, 'pink',
      [['bandpass', 520, 0.6], ['lowpass', 1800, 0.6]], 0.024, 0, outsideG);
    modParam(this, breeze.gain.gain, { rate: 0.064, depth: 0.008 });
  }

  _startRoom() {
    this._roomBird(350, 800);
    this._roomBreeze();
  }

  _roomBird(firstMin, firstMax) {
    if (!this.alive) return;
    const kinds = ['tweet', 'tweet', 'sparrow', 'warbler', 'trill', 'whistle'];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const pan = (Math.random() < 0.5 ? -1 : 1) * randRange(0.3, 0.75);
    let gain = randRange(0.016, 0.028);
    if (kind === 'trill') gain *= 0.85;
    this.ephemeral(2.2, (tr) => {
      soundBird(tr, kind, { gain, pan, cutoff: randRange(4600, 5600) });
    });
    const rate = 1.05 - 0.22 * this.pos;
    const base = 1500 / rate;
    this.later(base, base * 2.3, () => this._roomBird());
  }

  _roomBreeze() {
    if (!this.alive) return;
    const now = this.ctx.currentTime + 0.08;
    glideParam(this.roomTreeL.gain, randRange(0.045, 0.068), 1.6, this.ctx, now);
    glideParam(this.roomTreeR.gain, randRange(0.035, 0.055), 1.7, this.ctx, now);
    this.later(2200, 3600, () => {
      if (!this.alive) return;
      const n = this.ctx.currentTime + 0.08;
      glideParam(this.roomTreeL.gain, 0.03, 1.7, this.ctx, n);
      glideParam(this.roomTreeR.gain, 0.024, 1.7, this.ctx, n);
      this.later(3500, 6000, () => this._roomBreeze());
    });
  }

  /* ===== lamp: 冬风 -> 室内温暖 -> 破晓鸟声 ===== */
  _buildLamp() {
    const coldG = makeGain(this, 1); coldG.connect(this.out); this.lampCold = coldG;
    const warmG = makeGain(this, 0); warmG.connect(this.out); this.lampWarm = warmG;
    const dawnG = makeGain(this, 0); dawnG.connect(this.out); this.lampDawn = dawnG;

    const howl = noiseChain(this, 'pink',
      [['highpass', 180, 0.6], ['bandpass', 470, 1.6], ['lowpass', 2000, 0.6]], 0.05, -0.2, coldG);
    this.lampHowlGain = howl.gain;
    this.lampHowlFilter = howl.filters[1];
    modParam(this, howl.filters[1].detune, { rate: 0.067, depth: 230, phase: 0.3 });
    modParam(this, howl.gain.gain, { rate: 0.11, depth: 0.013, phase: 0.6 });
    modParam(this, howl.pan.pan, { rate: 0.047, depth: 0.25, phase: 0 });

    const air = noiseChain(this, 'pink',
      [['highpass', 350, 0.6], ['bandpass', 1050, 0.6], ['lowpass', 3200, 0.6]], 0.042, 0.35, coldG);
    modParam(this, air.filters[1].detune, { rate: 0.09, depth: 220, phase: 1 });
    modParam(this, air.gain.gain, { rate: 0.13, depth: 0.014, phase: 1.8 });
    modParam(this, air.pan.pan, { rate: 0.061, depth: 0.2, phase: 0.5 });

    const rumble = noiseChain(this, 'brown', [['lowpass', 190, 0.6]], 0.07, 0, coldG);
    modParam(this, rumble.gain.gain, { rate: 0.052, depth: 0.013, phase: 0.2 });

    // 室内：低音区暖色和声 + 炉火/房间的柔暖空气
    const pad = this.makePad(warmG, [
      [98, 0.04, 'sine', -4], [146.83, 0.03, 'sine', 3],
      [220, 0.014, 'triangle', 0], [246.94, 0.01, 'triangle', 0]
    ], 0.55, 430, 0.043, 0.09);
    modParam(this, pad.filter.detune, { rate: 0.031, depth: 30, phase: 0 });

    const stove = noiseChain(this, 'brown',
      [['highpass', 70, 0.6], ['lowpass', 330, 0.6]], 0.05, 0, warmG);
    modParam(this, stove.gain.gain, { rate: 0.73, depth: 0.007, phase: 0.2 });
    const airIn = noiseChain(this, 'pink',
      [['bandpass', 380, 0.6], ['lowpass', 1400, 0.6]], 0.024, 0, warmG);
    modParam(this, airIn.gain.gain, { rate: 0.081, depth: 0.006, phase: 1.2 });

    // 破晓：清冽晨风，鸟鸣由定时短音组成
    const breeze = noiseChain(this, 'pink',
      [['highpass', 900, 0.6], ['lowpass', 4500, 0.6]], 0.03, 0.1, dawnG);
    modParam(this, breeze.gain.gain, { rate: 0.083, depth: 0.009, phase: 0.5 });
    const airDawn = noiseChain(this, 'white',
      [['bandpass', 2700, 0.6], ['lowpass', 5200, 0.6]], 0.009, -0.2, dawnG);
    modParam(this, airDawn.gain.gain, { rate: 0.12, depth: 0.004, phase: 0.9 });
  }

  _lampProfile() {
    const p = this.pos;
    const cold = 1 - smoothstep(0.20, 0.58, p);
    const warm = smoothstep(0.16, 0.44, p) * (1 - 0.25 * smoothstep(0.72, 0.98, p));
    const dawn = smoothstep(0.55, 0.82, p);
    return { cold, warm, dawn };
  }

  _startLamp() {
    this._lampGustLoop();
    this._lampBirdLoop();
  }

  _lampGustLoop() {
    if (!this.alive) return;
    const prof = this._lampProfile();
    if (prof.cold < 0.08) {
      this.later(650, 900, () => this._lampGustLoop());
      return;
    }
    const ctx = this.ctx, now = ctx.currentTime + 0.08;
    glideParam(this.lampHowlGain.gain, 0.052 + Math.random() * 0.036, 1.1, ctx, now);
    glideParam(this.lampHowlFilter.frequency, 420 + Math.random() * 420, 1.0, ctx, now);
    this.later(2300, 3800, () => {
      if (!this.alive) return;
      const n = this.ctx.currentTime + 0.08;
      glideParam(this.lampHowlGain.gain, 0.044, 1.4, this.ctx, n);
      glideParam(this.lampHowlFilter.frequency, 460, 1.2, this.ctx, n);
      this.later(3200, 5800, () => this._lampGustLoop());
    });
  }

  _lampBirdLoop() {
    if (!this.alive) return;
    const prof = this._lampProfile();
    if (prof.dawn < 0.12) {
      this.later(450, 650, () => this._lampBirdLoop());
      return;
    }
    const r = Math.random();
    const kind = r < 0.46 ? 'sparrow' : (r < 0.82 ? 'warbler' : 'whistle');
    const pan = (Math.random() < 0.5 ? -1 : 1) * randRange(0.25, 0.7);
    const gain = randRange(0.016, 0.03) * (0.55 + 0.45 * prof.dawn);
    this.ephemeral(2.3, (tr) => {
      soundBird(tr, kind, { gain, pan, cutoff: randRange(4800, 5800) });
    });
    const base = 1600 - 450 * prof.dawn;
    this.later(base, base * 2.0, () => this._lampBirdLoop());
  }

  /* ===== letter: 纸张与回忆 ===== */
  _buildLetter() {
    const paperG = makeGain(this, 1); paperG.connect(this.out); this.letterPaper = paperG;
    const memG = makeGain(this, 1); memG.connect(this.out); this.letterMemory = memG;

    const paper = noiseChain(this, 'brown', [['lowpass', 230, 0.6]], 0.05, 0, paperG);
    modParam(this, paper.gain.gain, { rate: 0.06, depth: 0.009, phase: 0.2 });
    const air = noiseChain(this, 'pink',
      [['highpass', 1800, 0.6], ['lowpass', 5200, 0.6]], 0.011, 0.15, paperG);
    modParam(this, air.gain.gain, { rate: 0.09, depth: 0.004, phase: 0.9 });

    const pad = this.makePad(memG, [
      [146.83, 0.034, 'sine', -4], [146.83, 0.022, 'sine', 6], [220, 0.03, 'sine', 3],
      [293.66, 0.022, 'triangle', 0], [329.63, 0.016, 'sine', -3], [369.99, 0.018, 'triangle', 4]
    ], 0.42, 780, 0.036, 0.09);
    modParam(this, pad.filter.detune, { rate: 0.047, depth: 28, phase: 0.3 });

    const low = noiseChain(this, 'pink',
      [['bandpass', 520, 0.6], ['lowpass', 1600, 0.6]], 0.018, -0.1, memG);
    modParam(this, low.gain.gain, { rate: 0.057, depth: 0.006, phase: 1 });
  }

  _startLetter() {
    this.later(3600, 6400, () => this._letterRustle());
  }

  _letterRustle() {
    if (!this.alive) return;
    const pan = randRange(-0.55, 0.55);
    const sc = randRange(0.28, 0.5);
    this.ephemeral(1.5, (tr) => {
      soundPaper(tr, { scale: sc, pan });
    });
    const base = 5200 + this.pos * 2400;
    this.later(base, base * 2.0, () => this._letterRustle());
  }

  /* ===== shared loops / position ===== */
  startLoops() {
    switch (this.id) {
      case 'cover': this._startCover(); break;
      case 'field': this._startField(); break;
      case 'lane': this._startLane(); break;
      case 'sea': this._startSea(); break;
      case 'room': this._startRoom(); break;
      case 'lamp': this._startLamp(); break;
      case 'letter': this._startLetter(); break;
      default: this._startCover();
    }
  }

  applyPosition(p, immediate) {
    switch (this.id) {
      case 'cover': {
        this.setP(this.warmG.gain, 0.82 + 0.48 * p, immediate);
        this.setP(this.windG.gain, 1.0 - 0.25 * p, immediate);
        this.setP(this.treeG.gain, 1.0 - 0.28 * p, immediate);
        break;
      }
      case 'field': {
        this.setP(this.wheatG.gain, 0.92 + 0.14 * p, immediate);
        this.setP(this.insectG.gain, 0.62 + 0.75 * p, immediate);
        this.setP(this.birdG.gain, 1.0 - 0.8 * p, immediate);
        this.setP(this.airG.gain, 0.85 + 0.3 * p, immediate);
        break;
      }
      case 'lane': {
        this.setP(this.waterG.gain, 0.88 + 0.18 * p, immediate);
        this.setP(this.dripG.gain, 0.9 + 0.2 * p, immediate);
        this.setP(this.airG.gain, 0.9 + 0.2 * p, immediate);
        break;
      }
      case 'sea': {
        this.setP(this.seaWindG.gain, 0.68 + 0.7 * p, immediate, 1.2);
        this.setP(this.seaCloth.gain, 1.08 - 0.7 * p, immediate, 1.0);
        this.setP(this.seaNight.gain, smoothstep(0.1, 0.9, p), immediate, 1.4);
        if (this.sea) {
          const bright = 1 - 0.36 * p;
          this.setP(this.sea.swellLFilter.frequency, 950 * bright, immediate, 1.3);
          this.setP(this.sea.swellRFilter.frequency, 820 * bright, immediate, 1.3);
          this.setP(this.sea.windFilter.frequency, 620 * (1 - 0.28 * p), immediate, 1.3);
        }
        break;
      }
      case 'room': {
        this.setP(this.roomBirdG.gain, 1.05 - 0.25 * p, immediate);
        this.setP(this.roomOutside.gain, 0.9 + 0.2 * p, immediate);
        this.setP(this.roomInside.gain, 1.0 - 0.05 * p, immediate);
        break;
      }
      case 'lamp': {
        const prof = this._lampProfile();
        this.setP(this.lampCold.gain, prof.cold, immediate, 1.0);
        this.setP(this.lampWarm.gain, prof.warm, immediate, 1.0);
        this.setP(this.lampDawn.gain, prof.dawn, immediate, 1.0);
        break;
      }
      case 'letter': {
        this.setP(this.letterPaper.gain, 0.95 - 0.25 * p, immediate);
        this.setP(this.letterMemory.gain, 0.68 + 0.54 * p, immediate);
        break;
      }
      default: break;
    }
  }

  setPosition(p, immediate = false) {
    this.pos = clamp01(p, 0);
    if (!this.alive) return;
    this.applyPosition(this.pos, immediate);
  }
}

/* ---------- Engine ---------- */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.graph = null;
    this.enabled = false;
    this._wantEnabled = false;
    this.hiddenFlag = false;
    this.muted = false;
    this.destroyed = false;
    this.volumeLevel = 0.78;
    this.activeSceneId = 'cover';
    this.positionValue = 0;
    this.activeScene = null;
    this.allScenes = new Set();
    this.voices = [];
    this.fxVoices = [];
    this._opSeq = 0;
    this._disableTimer = null;
  }

  _targetGain() {
    return 0.9 * Math.pow(clamp(this.volumeLevel, 0, 1), 1.5);
  }

  _cancelDisableTimer() {
    if (this._disableTimer) {
      clearTimeout(this._disableTimer);
      this._disableTimer = null;
    }
  }

  _ensureGraph() {
    if (this.ctx && this.graph) return true;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof AC !== 'function') return false;
    let ctx = null;
    try {
      try { ctx = new AC({ latencyHint: 'interactive' }); }
      catch (_) { ctx = new AC(); }
      if (!ctx) return false;
      const g = {};
      g.ctx = ctx;
      g.noise = createNoiseBuffers(ctx);

      g.master = ctx.createGain();
      g.master.gain.value = 0;
      g.limiter = ctx.createDynamicsCompressor();
      g.limiter.threshold.value = -12;
      g.limiter.knee.value = 16;
      g.limiter.ratio.value = 4;
      g.limiter.attack.value = 0.006;
      g.limiter.release.value = 0.22;
      g.master.connect(g.limiter);
      g.limiter.connect(ctx.destination);

      g.reverb = ctx.createConvolver();
      g.reverb.normalize = true;
      g.reverb.buffer = createImpulse(ctx);
      g.reverbReturn = ctx.createGain();
      g.reverbReturn.gain.value = 0.9;
      g.reverb.connect(g.reverbReturn);
      g.reverbReturn.connect(g.master);

      g.pianoDry = ctx.createGain();
      g.pianoDry.gain.value = MIX.cover.pianoDry;
      g.pianoDry.connect(g.master);
      g.pianoWet = ctx.createGain();
      g.pianoWet.gain.value = MIX.cover.pianoWet;
      g.pianoWet.connect(g.reverb);
      g.fxDry = ctx.createGain();
      g.fxDry.gain.value = 1;
      g.fxDry.connect(g.master);
      g.fxWet = ctx.createGain();
      g.fxWet.gain.value = MIX.cover.fxWet;
      g.fxWet.connect(g.reverb);

      this.ctx = ctx;
      this.graph = g;
      return true;
    } catch (_) {
      if (ctx) { try { const p = ctx.close(); if (p && p.catch) p.catch(() => {}); } catch (__) { /* ignore */ } }
      this.ctx = null;
      this.graph = null;
      return false;
    }
  }

  _updateMix(id) {
    if (!this.ctx || !this.graph) return;
    const m = MIX[id] || MIX.cover;
    const now = this.ctx.currentTime;
    rampParam(this.graph.pianoDry.gain, m.pianoDry, 0.9, this.ctx, now);
    rampParam(this.graph.pianoWet.gain, m.pianoWet, 0.9, this.ctx, now);
    rampParam(this.graph.fxWet.gain, m.fxWet, 0.9, this.ctx, now);
  }

  _retireScene(scene, fade, immediate) {
    if (!scene || !scene.alive) {
      if (scene && immediate) this._disposeSceneNow(scene);
      return;
    }
    scene.alive = false;
    scene.clearTimers();
    if (immediate || !this.ctx || !this.graph) {
      this._disposeSceneNow(scene);
      return;
    }
    const ctx = this.ctx;
    const f = Math.max(0.02, fade);
    rampParam(scene.out.gain, 0, f, ctx);
    scene._cleanupTimer = setTimeout(() => {
      scene._cleanupTimer = null;
      this._disposeSceneNow(scene);
    }, f * 1000 + 80);
  }

  _disposeSceneNow(scene) {
    if (!scene) return;
    if (scene._cleanupTimer) {
      clearTimeout(scene._cleanupTimer);
      scene._cleanupTimer = null;
    }
    try { scene.disposeNow(); } catch (_) { /* ignore */ }
    this.allScenes.delete(scene);
  }

  _applyActiveScene() {
    if (!this.enabled || !this.ctx || !this.graph || !this._wantEnabled) return;
    const id = this.activeSceneId;
    if (this.activeScene && this.activeScene.alive && this.activeScene.id === id) return;

    let old = null;
    if (this.activeScene) {
      old = this.activeScene;
      this.activeScene = null;
      this._retireScene(old, SCENE_FADE_OUT, false);
    }
    // 资源上界：除正在淡出的旧场景外，任何更早的残留场景立即释放
    for (const s of Array.from(this.allScenes)) {
      if (s !== old) this._disposeSceneNow(s);
    }
    let sc = null;
    try {
      sc = new Scene(this, id, this.positionValue);
      this.activeScene = sc;
      this.allScenes.add(sc);
      this._updateMix(id);
    } catch (_) {
      if (sc) this._disposeSceneNow(sc);
      this.activeScene = null;
    }
  }

  _finalizeDisable() {
    for (const s of Array.from(this.allScenes)) this._disposeSceneNow(s);
    this.activeScene = null;
    for (const v of this.voices.slice()) { try { v.dispose(); } catch (_) { /* ignore */ } }
    this.voices.length = 0;
    for (const v of this.fxVoices.slice()) { try { v.dispose(); } catch (_) { /* ignore */ } }
    this.fxVoices.length = 0;
    if (this.graph) {
      try {
        const t = this.ctx.currentTime;
        this.graph.master.gain.cancelScheduledValues(t);
        this.graph.master.gain.setValueAtTime(0, t);
      } catch (_) { /* ignore */ }
    }
    if (this.ctx && this.ctx.state === 'running') {
      try {
        const p = this.ctx.suspend();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) { /* ignore */ }
    }
  }

  _deactivate(fade = 0.09) {
    this.enabled = false;
    this._wantEnabled = false;
    const seq = ++this._opSeq;
    this._cancelDisableTimer();
    if (!this.ctx || !this.graph) {
      if (this.activeScene) { this._retireScene(this.activeScene, 0, true); this.activeScene = null; }
      return;
    }
    const ctx = this.ctx;
    const f = Math.max(0.03, fade);
    if (this.activeScene) {
      this._retireScene(this.activeScene, f, false);
      this.activeScene = null;
    }
    rampParam(this.graph.master.gain, 0, f, ctx);
    this._disableTimer = setTimeout(() => {
      this._disableTimer = null;
      if (this.destroyed || this.enabled || this._opSeq !== seq) return;
      this._finalizeDisable();
    }, Math.ceil(f * 1000) + 35);
  }

  async enable() {
    if (this.destroyed || this.hiddenFlag) return false;
    this.muted = false;
    this._wantEnabled = true;
    const seq = ++this._opSeq;
    this._cancelDisableTimer();
    if (!this._ensureGraph()) {
      if (this._opSeq === seq) this._wantEnabled = false;
      return false;
    }
    const ctx = this.ctx;
    try {
      if (ctx.state !== 'running') await ctx.resume();
    } catch (_) {
      if (this._opSeq === seq) {
        this._wantEnabled = false;
        this._deactivate(0.05);
      }
      return false;
    }
    if (this.destroyed || this.hiddenFlag || !this._wantEnabled || this._opSeq !== seq) return false;
    if (ctx.state !== 'running') {
      this._deactivate(0.05);
      return false;
    }
    this.enabled = true;
    const now = ctx.currentTime;
    rampParam(this.graph.master.gain, this._targetGain(), 0.45, ctx, now);
    this._applyActiveScene();
    return true;
  }

  mute() {
    if (this.destroyed) return;
    this.muted = true;
    this._deactivate(0.09);
  }

  volume(v) {
    if (v === null || v === undefined || v === '') return this.volumeLevel;
    const n = Number(v);
    if (!Number.isFinite(n)) return this.volumeLevel;
    this.volumeLevel = clamp(n, 0, 1);
    if (this.enabled && !this.destroyed && this.ctx && this.graph) {
      rampParam(this.graph.master.gain, this._targetGain(), 0.12, this.ctx);
    }
    return this.volumeLevel;
  }

  scene(id) {
    if (this.destroyed || typeof id !== 'string' || !SCENE_IDS.has(id)) return this.activeSceneId;
    if (id === this.activeSceneId) {
      if (!this.enabled) return this.activeSceneId;
      if (this.activeScene && this.activeScene.alive) return this.activeSceneId;
    }
    this.activeSceneId = id;
    if (this.enabled) this._applyActiveScene();
    return this.activeSceneId;
  }

  position(v) {
    if (v === null || v === undefined || v === '') return this.positionValue;
    const n = Number(v);
    if (!Number.isFinite(n)) return this.positionValue;
    this.positionValue = clamp(n, 0, 1);
    if (this.activeScene && this.activeScene.alive) {
      try { this.activeScene.setPosition(this.positionValue, false); } catch (_) { /* ignore */ }
    }
    return this.positionValue;
  }

  note(midi, velocity = 0.7) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running' || !this.graph) return false;
    const m = Math.round(Number(midi));
    if (!Number.isFinite(m) || m < PIANO_MIN || m > PIANO_MAX) return false;
    let vel = velocity === undefined ? 0.7 : Number(velocity);
    if (!Number.isFinite(vel)) vel = 0.7;
    vel = clamp(vel, 0.05, 1);

    // 同键重击：旧音立即进入制音释放
    for (const v of this.voices) {
      if (v.midi === m && !v.released) v.release(0.06);
    }
    // 活动声部上限
    const active = this.voices.filter((v) => !v.released);
    if (active.length >= MAX_PIANO_ACTIVE) active[0].release(0.035);
    // 总声部上限（含释放尾巴），优先回收已释放的旧声部
    while (this.voices.length >= MAX_PIANO_TOTAL) {
      const idx = this.voices.findIndex((v) => v.released);
      if (idx >= 0) {
        this.voices[idx].dispose();
        continue;
      }
      const victim = this.voices[0];
      victim.release(0.02);
      if (this.voices.length > MAX_PIANO_TOTAL + 1) victim.dispose();
      else break;
    }
    try {
      const voice = new PianoVoice(this, m, vel);
      this.voices.push(voice);
      return true;
    } catch (_) {
      return false;
    }
  }

  noteOff(midi) {
    if (!this.enabled || !this.ctx) return false;
    const m = Math.round(Number(midi));
    if (!Number.isFinite(m)) return false;
    let found = false;
    for (const v of this.voices) {
      if (v.midi === m && !v.released) {
        v.release();
        found = true;
      }
    }
    return found;
  }

  _pushFxVoice(voice) {
    while (this.fxVoices.length >= MAX_FX_VOICES) {
      const old = this.fxVoices[0];
      if (!old) break;
      old.dispose();
    }
    this.fxVoices.push(voice);
  }

  effect(id) {
    if (!EFFECT_IDS.has(id) || !this.enabled || !this.ctx || this.ctx.state !== 'running' || !this.graph) return false;
    const voice = new FxVoice(this, id);
    this._pushFxVoice(voice);
    try {
      let dur = 0;
      switch (id) {
        case 'paper': dur = soundPaper(voice, { scale: 1, pan: randRange(-0.12, 0.12) }); break;
        case 'foil': dur = soundFoil(voice, { scale: 1, pan: randRange(-0.1, 0.1) }); break;
        case 'step': dur = soundStep(voice, { scale: 1, pan: randRange(-0.15, 0.15) }); break;
        case 'train': dur = soundTrain(voice, { scale: 1, panFrom: -0.78, panTo: 0.78 }); break;
        case 'switch': dur = soundSwitch(voice, { scale: 1, pan: randRange(-0.05, 0.1) }); break;
        case 'wind': dur = soundWind(voice, { scale: 1 }); break;
        default: break;
      }
      voice.finish(dur);
      return true;
    } catch (_) {
      voice.dispose();
      return false;
    }
  }

  _spawnTrainFx(scale = 0.68, panFrom = -0.78, panTo = 0.72) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running' || !this.graph) return false;
    const voice = new FxVoice(this, 'train');
    this._pushFxVoice(voice);
    try {
      const dur = soundTrain(voice, { scale, panFrom, panTo });
      voice.finish(dur);
      return true;
    } catch (_) {
      voice.dispose();
      return false;
    }
  }

  hidden(bool) {
    if (this.destroyed) return;
    const h = !!bool;
    if (h) {
      this.hiddenFlag = true;
      this._deactivate(0.09);
    } else {
      // 恢复可见绝不自动开声，等待界面在用户手势里再次调用 enable()
      this.hiddenFlag = false;
    }
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.enabled = false;
    this._wantEnabled = false;
    ++this._opSeq;
    this._cancelDisableTimer();
    this.activeScene = null;
    for (const s of Array.from(this.allScenes)) this._disposeSceneNow(s);
    for (const v of this.voices.slice()) { try { v.dispose(); } catch (_) { /* ignore */ } }
    this.voices.length = 0;
    for (const v of this.fxVoices.slice()) { try { v.dispose(); } catch (_) { /* ignore */ } }
    this.fxVoices.length = 0;
    const ctx = this.ctx;
    const g = this.graph;
    this.ctx = null;
    this.graph = null;
    if (g) {
      const nodes = [g.master, g.limiter, g.reverb, g.reverbReturn, g.pianoDry, g.pianoWet, g.fxDry, g.fxWet];
      for (const n of nodes) { try { n.disconnect(); } catch (_) { /* ignore */ } }
      try { g.reverb.buffer = null; } catch (_) { /* ignore */ }
    }
    if (ctx) {
      try {
        const p = ctx.close();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) { /* ignore */ }
    }
  }
}

export function createSound() {
  const engine = new SoundEngine();
  return {
    enable: () => engine.enable(),
    mute: () => engine.mute(),
    volume: (v) => engine.volume(v),
    scene: (id) => engine.scene(id),
    position: (v) => engine.position(v),
    note: (midi, velocity = 0.7) => engine.note(midi, velocity),
    noteOff: (midi) => engine.noteOff(midi),
    effect: (id) => engine.effect(id),
    hidden: (bool) => engine.hidden(bool),
    destroy: () => engine.destroy()
  };
}
