/*
 * 《可能存在的读者》场景渲染运行时
 * 纯原生 ES Module，无外部依赖。唯一导出：createStage(canvas)。
 *
 * 职责：画布分辨率/画质、RAF 调度、主底图与场景图层加载与降级、
 * 进度与镜头矩形、输入与最近弹琴状态、明信片离屏截帧。
 * 不创建音频、不操作 canvas 以外的页面 DOM。
 */

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const RESERVED_NAMES = new Set([
  '__proto__', 'prototype', 'constructor', 'toString', 'valueOf',
  'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString'
]);
const FALLBACK_COLOR = '#181614';
const DEFAULT_NAT_W = 1672;
const DEFAULT_NAT_H = 941;
const LOAD_TIMEOUT = 15000;
// Timings follow scene time so a page of prose can hold even the half-lit window.
function travelTime(id, target) {
  if (id === 'lamp') return target === 1 ? 4.8 : target === .5 ? 1.9 : 2.4;
  if (id === 'room') return 1.65;
  if (id === 'field') return 1.48;
  if (id === 'lane') return 1.4;
  return 1.06;
}
const NOTE_TTL = 4;
const MAX_NOTES = 24;
const MAX_DT = 0.1;
// 海景在极宽画布上最多裁掉画面底部 12%，保证海面与沙滩可见
const SEA_MAX_BOTTOM_CROP = 0.12;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp01Value = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? clamp01(n) : fallback;
};
const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

function isSafeName(name) {
  return typeof name === 'string' && NAME_RE.test(name) && !RESERVED_NAMES.has(name);
}

/* 归一化配置；非法 id 返回 null，非法 art/layer 名称被丢弃而不是拼进 URL。 */
function normalizeConfig(config, quiet) {
  if (!config || typeof config !== 'object') return null;
  const id = config.id;
  if (!isSafeName(id)) {
    if (!quiet) console.warn('[stage] invalid config.id');
    return null;
  }
  // The first plate is the starting view. An effect may use a second image
  // named after the chapter itself (the red umbrella in the empty lane).
  const art = [];
  const seen = new Set();
  if (Array.isArray(config.art)) {
    for (const raw of config.art) {
      if (typeof raw !== 'string') continue;
      if (!isSafeName(raw)) {
        if (!quiet) console.warn('[stage] ignored unsafe art name:', raw);
        continue;
      }
      if (!seen.has(raw)) { seen.add(raw); art.push(raw); }
    }
  }
  if (!art.length) { art.push(id); seen.add(id); }
  const main = art[0];
  const alias = !seen.has(id);
  let fx = 0.5;
  let fy = 0.5;
  if (Array.isArray(config.focus) && config.focus.length >= 2) {
    const a = Number(config.focus[0]);
    const b = Number(config.focus[1]);
    if (Number.isFinite(a) && Number.isFinite(b)) { fx = clamp01(a); fy = clamp01(b); }
  }
  const layers = [];
  if (Array.isArray(config.layers)) {
    for (const raw of config.layers) {
      if (typeof raw !== 'string') continue;
      if (!isSafeName(raw)) {
        if (!quiet) console.warn('[stage] ignored unsafe layer name:', raw);
        continue;
      }
      if (layers.length < 32) layers.push(raw);
    }
  }
  return { id, art, main, alias, focus: [fx, fy], layers };
}

/*
 * rect：主底图按 cover 铺满画布的 CSS 像素位置与大小（可超出画布）。
 * - field：随进度做镜头推进，原图锚点 [0.51,0.55] -> [0.40,0.53]，缩放 1 -> 1.48。
 * - 其它：focus 指定的原图归一化锚点尽量居中，clamp 保证不露边。
 * - sea：画布极宽时把锚点适度下移，限制底部裁切，保证海面与沙滩可见。
 */
function computeRect(rect, id, focus, progress, cw, ch, natW, natH) {
  let fx = focus[0];
  let fy = focus[1];
  let zoom = 1;
  const p = clamp01(progress);
  if (id === 'field') {
    fx = 0.51 - 0.11 * p;
    fy = 0.55 - 0.02 * p;
    zoom = 1 + 0.48 * p;
  } else if (id === 'room' && cw < ch * 1.05) {
    fx -= .08 * p;
  }
  const cover = Math.max(cw / natW, ch / natH);
  const rw = natW * cover * zoom;
  const rh = natH * cover * zoom;
  if (id === 'sea') {
    const minFy = 1 - SEA_MAX_BOTTOM_CROP - ch / (2 * rh);
    if (fy < minFy) fy = minFy;
    if (fy > 1) fy = 1;
  }
  const x = cw / 2 - fx * rw;
  const y = ch / 2 - fy * rh;
  rect.x = Math.min(0, Math.max(cw - rw, x));
  rect.y = Math.min(0, Math.max(ch - rh, y));
  rect.w = rw;
  rect.h = rh;
}

function expireNotes(notes, t) {
  let k = 0;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (t - n.t <= NOTE_TTL) notes[k++] = n;
  }
  notes.length = k;
}

function easeInOutCubic(u) {
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

function loadImageRaw(name) {
  return new Promise((resolve, reject) => {
    let img;
    try {
      const Ctor = typeof Image !== 'undefined' ? Image : null;
      if (!Ctor) throw new Error('Image constructor unavailable');
      img = new Ctor();
    } catch (err) { reject(err); return; }
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      img.onload = null;
      img.onerror = null;
      if (ok && img.naturalWidth > 0 && img.naturalHeight > 0) resolve(img);
      else reject(new Error('[stage] image failed: ' + name));
    };
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => finish(true), () => finish(img.naturalWidth > 0));
      } else finish(true);
    };
    img.onerror = () => finish(false);
    try {
      img.decoding = 'async';
      img.src = new URL('./art/' + name + '.webp', import.meta.url).href;
    } catch (err) { finish(false); }
  });
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      reject(new Error('timeout'));
    }, Math.max(1, ms));
    promise.then((value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    }, (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(err);
    });
  });
}

function settleBefore(promise, deadline) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, Math.max(0, deadline - nowMs()));
    promise.then(finish, finish);
  });
}

export function createStage(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new TypeError('createStage(canvas): a canvas element is required');
  }
  const doc = canvas.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const win = (doc && doc.defaultView) || (typeof window !== 'undefined' ? window : null);
  const ctx = canvas.getContext('2d');
  if (!ctx) console.error('[stage] 2D canvas context unavailable');

  /* ---------- 闭包状态 ---------- */
  let destroyed = false;
  let active = null;                 // 当前生效场景状态
  let paused = false;
  let hidden = !!(doc && doc.hidden);
  let onFrameCb = null;
  let loadSeq = 0;
  let prefetchCache = null;          // 仅保留最近一次预取：name -> Promise<HTMLImageElement>
  let cssW = 0;
  let cssH = 0;

  let qualityMode = 'auto';
  let actualQuality = 'high';
  let autoResScale = 1;
  let targetFps = 60;
  let flagMobile = false;
  let flagLowPower = false;

  let running = false;
  let rafId = 0;
  let lastDrawTs = null;
  let framesSkipped = 0;
  let prevRafTs = null;
  let refreshMs = 1000 / 60;
  const monSamples = [];
  let monSlowWindows = 0;
  let monWarmup = 12;

  const loggedErrors = new Set();
  let ro = null;
  let visHandler = null;
  let resizeHandler = null;

  function reportOnce(key, err) {
    if (loggedErrors.has(key)) return;
    if (loggedErrors.size > 80) loggedErrors.clear();
    loggedErrors.add(key);
    console.error('[stage] ' + key, err);
  }

  /* ---------- 设备与画质 ---------- */
  function refreshDeviceFlags() {
    let mobile = false;
    let low = false;
    try {
      const nav = (win && win.navigator) || {};
      const ua = nav.userAgent || '';
      if (/Mobi|Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua)) mobile = true;
      if (!mobile && win && typeof win.matchMedia === 'function') {
        if (win.matchMedia('(pointer: coarse)').matches) mobile = true;
      }
      if (nav.connection && (nav.connection.saveData === true || /(^|-)2g$/.test(String(nav.connection.effectiveType || '')))) low = true;
      if (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 2) low = true;
      if (typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 && nav.deviceMemory <= 2) low = true;
    } catch (_) { /* 环境缺失时按桌面默认处理 */ }
    flagMobile = mobile;
    flagLowPower = low;
  }

  function computeTargetFps() {
    return (actualQuality === 'low' || flagMobile || flagLowPower) ? 30 : 60;
  }

  function evaluateQuality() {
    if (qualityMode === 'auto') actualQuality = flagLowPower ? 'low' : 'high';
    else actualQuality = qualityMode;
    autoResScale = 1;
    targetFps = computeTargetFps();
    framesSkipped = 0;
  }

  function computeEffectiveDpr(w, h) {
    const raw = clamp(Number(win && win.devicePixelRatio) || 1, 0.5, 4);
    const low = actualQuality === 'low';
    const maxDpr = low ? 1 : 2;
    const maxPixels = low
      ? (flagMobile ? 0.8e6 : 1.2e6)
      : (flagMobile ? 1.6e6 : 2.8e6);
    let dpr = Math.min(raw, maxDpr, Math.sqrt(maxPixels / Math.max(1, w * h)));
    if (qualityMode === 'auto') dpr *= autoResScale;
    return clamp(dpr, 0.5, raw);
  }

  function syncBacking(w, h) {
    const dpr = computeEffectiveDpr(w, h);
    const bw = Math.max(1, Math.round(w * dpr));
    const bh = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    return dpr;
  }

  function paintEmpty() {
    if (!ctx) return;
    try {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = FALLBACK_COLOR;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    } catch (err) { reportOnce('paint-empty', err); }
  }

  /* ---------- 资源加载 ---------- */
  async function loadImagesFor(names, deadline, usePrefetch) {
    const result = new Map();
    const tasks = names.map((name) => {
      let p = null;
      if (usePrefetch && prefetchCache && prefetchCache.has(name)) {
        p = prefetchCache.get(name);
        prefetchCache.delete(name);
        // 预取失败时补一次正常加载，避免一次静默失败拖垮场景
        p = p.catch(() => loadImageRaw(name));
      } else {
        p = loadImageRaw(name);
      }
      return p.then((img) => {
        if (img && img.naturalWidth > 0) result.set(name, img);
      }, () => { /* 单图失败由调用方统一记录并降级 */ });
    });
    await settleBefore(Promise.all(tasks), deadline);
    return result;
  }

  async function loadLayerInstance(name, timeoutMs) {
    let mod;
    try {
      const url = new URL('./scenes/' + name + '.js', import.meta.url).href;
      mod = await withTimeout(import(url), timeoutMs);
    } catch (err) {
      console.warn('[stage] layer import failed:', name, err);
      return null;
    }
    let inst = null;
    try {
      if (!mod || typeof mod.create !== 'function') throw new Error('missing export create()');
      inst = mod.create();
      if (!inst || typeof inst.draw !== 'function') throw new Error('create() must return an object with draw(f)');
      return { name, inst, disposed: false };
    } catch (err) {
      if (inst) { try { if (typeof inst.dispose === 'function') inst.dispose(); } catch (_) { /* ignore */ } }
      console.warn('[stage] layer init failed:', name, err);
      return null;
    }
  }

  function disposeEntry(entry) {
    if (!entry || entry.disposed) return;
    entry.disposed = true;
    const inst = entry.inst;
    entry.inst = null;
    try {
      if (inst && typeof inst.dispose === 'function') inst.dispose();
    } catch (err) { reportOnce('dispose:' + entry.name, err); }
  }

  function disposeEntries(list) {
    if (!list) return;
    for (let i = 0; i < list.length; i++) disposeEntry(list[i]);
    list.length = 0;
  }

  function disposeState(state) {
    if (!state) return;
    disposeEntries(state.layers);
    state.main = null;
    state.mainBroken = false;
    state.images = null;
    state.frame.images = null;
    state.frame.notes.length = 0;
    state.frame.notes = [];
    state.notes = state.frame.notes;
  }

  /* ---------- 场景状态与绘制 ---------- */
  function createState(norm, images, main, layers, initialProgress, targetCtx, targetCanvas) {
    const p = clamp01Value(initialProgress, 0);
    const pointer = { x: 0, y: 0, down: false, inside: false };
    const rect = { x: 0, y: 0, w: 0, h: 0 };
    const notes = [];
    const frame = {
      ctx: targetCtx, w: 0, h: 0, dpr: 1, t: 0, dt: 0,
      still: paused, quality: actualQuality, progress: p,
      images, rect, pointer, notes
    };
    return {
      id: norm.id, mainId: norm.main, aliasId: norm.alias, focus: norm.focus, art: norm.art,
      ctx: targetCtx, canvas: targetCanvas,
      images, main, mainBroken: false, layers,
      frame, rect, pointer, notes,
      t: 0, progress: p, progressFrom: p, progressTarget: p, progressStart: 0, easing: false
    };
  }

  function advanceProgress(state) {
    if (!state.easing) return;
    const u = (state.t - state.progressStart) / travelTime(state.id, state.progressTarget);
    if (u >= 1) {
      state.progress = state.progressTarget;
      state.easing = false;
    } else if (u > 0) {
      state.progress = state.progressFrom + (state.progressTarget - state.progressFrom) * easeInOutCubic(u);
    } else {
      state.progress = state.progressFrom;
    }
  }

  /*
   * 画一帧：外层 ctx.save() + setTransform(dpr,...)，先铺纯色底，再画主底图，
   * 再按顺序给每个图层 save/setTransform/restore 后 draw(f)。
   * 图层抛错只记录一次并卸载该层，主底图不受影响；主图绘制失败退成纯色。
   */
  function paintState(state, view, opts) {
    const w = view.w;
    const h = view.h;
    const dpr = view.dpr;
    const c = state.ctx;
    const f = state.frame;

    if (opts.advance && opts.dt > 0) state.t += opts.dt;
    if (state.easing && opts.updateProgress !== false) advanceProgress(state);
    if (state.notes.length) expireNotes(state.notes, state.t);

    f.ctx = c;
    f.w = w;
    f.h = h;
    f.dpr = dpr;
    f.t = state.t;
    f.dt = opts.advance && opts.dt > 0 ? opts.dt : 0;
    f.still = !!opts.still;
    f.quality = opts.quality;
    f.progress = state.progress;
    f.images = state.images || {};
    f.rect = state.rect;
    f.pointer = state.pointer;
    f.notes = state.notes;

    if (w > 0 && h > 0) {
      const natW = state.main && state.main.naturalWidth > 0 ? state.main.naturalWidth : DEFAULT_NAT_W;
      const natH = state.main && state.main.naturalHeight > 0 ? state.main.naturalHeight : DEFAULT_NAT_H;
      computeRect(f.rect, state.id, state.focus, state.progress, w, h, natW, natH);
    } else {
      f.rect.x = 0; f.rect.y = 0; f.rect.w = 0; f.rect.h = 0;
    }
    if (!c || w <= 0 || h <= 0) return false;

    let attempts = 0;
    let again = false;
    do {
      again = false;
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = FALLBACK_COLOR;
      c.fillRect(0, 0, state.canvas.width, state.canvas.height);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (state.main && !state.mainBroken) {
        try {
          c.imageSmoothingEnabled = true;
          c.imageSmoothingQuality = opts.quality === 'high' ? 'high' : 'low';
          c.drawImage(state.main, f.rect.x, f.rect.y, f.rect.w, f.rect.h);
        } catch (err) {
          reportOnce('main:' + state.id, err);
          state.mainBroken = true;
          disposeEntries(state.layers);
        }
      }

      if (state.main && !state.mainBroken) {
        for (let i = 0; i < state.layers.length; i++) {
          const entry = state.layers[i];
          let failed = false;
          c.save();
          c.setTransform(dpr, 0, 0, dpr, 0, 0);
          try {
            entry.inst.draw(f);
          } catch (err) {
            failed = true;
            reportOnce('layer:' + state.id + '/' + entry.name, err);
          } finally {
            try { c.restore(); } catch (_) { /* ignore */ }
          }
          if (failed) {
            state.layers.splice(i, 1);
            i--;
            disposeEntry(entry);
            again = true;
          }
        }
      }
      try { c.restore(); } catch (_) { /* ignore */ }
      attempts++;
    } while (again && attempts < 3);
    return true;
  }

  function paintLive(state, advance, dt, now) {
    if (!state) return;
    const ts = now === undefined ? nowMs() : now;
    const opts = {
      advance, dt,
      still: paused,
      quality: actualQuality,
      now: ts
    };
    if (cssW <= 0 || cssH <= 0) {
      paintState(state, { w: 0, h: 0, dpr: 1 }, opts);
      return;
    }
    const dpr = syncBacking(cssW, cssH);
    const painted = paintState(state, { w: cssW, h: cssH, dpr }, opts);
    if (painted && onFrameCb) {
      try { onFrameCb(state.frame); }
      catch (err) { reportOnce('onFrame', err); }
    }
  }

  function paintIdleSafe() {
    if (destroyed || !active || hidden) return;
    try { paintLive(active, false, 0, nowMs()); }
    catch (err) { reportOnce('paint', err); }
  }

  function refreshBackingAndRepaint() {
    if (destroyed || cssW <= 0 || cssH <= 0) return;
    syncBacking(cssW, cssH);
    if (!active) { paintEmpty(); return; }
    if (hidden) return;
    paintIdleSafe();
  }

  /* ---------- RAF 与帧预算 ---------- */
  function computeSkipFactor() {
    const targetInterval = 1000 / targetFps;
    return clamp(Math.floor(targetInterval / Math.max(4, refreshMs) + 0.25), 1, 8);
  }

  function startLoop() {
    if (running || destroyed || !active || paused || hidden) return;
    if (cssW <= 0 || cssH <= 0) return;
    if (!win || typeof win.requestAnimationFrame !== 'function') return;
    running = true;
    rafId = 0;
    lastDrawTs = null;
    framesSkipped = 0;
    prevRafTs = null;
    monSamples.length = 0;
    monSlowWindows = 0;
    monWarmup = 14;
    rafId = win.requestAnimationFrame(onRaf);
  }

  function stopLoop() {
    running = false;
    if (rafId && win && typeof win.cancelAnimationFrame === 'function') {
      try { win.cancelAnimationFrame(rafId); } catch (_) { /* ignore */ }
    }
    rafId = 0;
    lastDrawTs = null;
    framesSkipped = 0;
    prevRafTs = null;
  }

  function ensureRunningOrPaint() {
    if (destroyed || !active || paused || hidden || cssW <= 0 || cssH <= 0) return;
    if (running) return;
    startLoop();
    if (!running) paintIdleSafe();
  }

  function onRaf(ts) {
    rafId = 0;
    if (!running) return;
    if (destroyed || !active || paused || hidden) { stopLoop(); return; }
    if (win && typeof win.requestAnimationFrame === 'function') rafId = win.requestAnimationFrame(onRaf);
    if (typeof ts !== 'number') ts = nowMs();

    // 相邻 rAF 间隔估计屏幕刷新率，用来决定 60/30fps 抽帧步长
    if (prevRafTs !== null) {
      const d = ts - prevRafTs;
      if (d > 2 && d < 80) {
        const cd = clamp(d, 4, 34);
        refreshMs += (cd - refreshMs) * 0.15;
      }
    }
    prevRafTs = ts;

    if (lastDrawTs === null) {
      // 恢复/启动后的第一帧：dt=0，避免时间跳跃
      lastDrawTs = ts;
      framesSkipped = 0;
      try { paintLive(active, false, 0, ts); } catch (err) { reportOnce('paint', err); }
      return;
    }
    framesSkipped++;
    if (framesSkipped < computeSkipFactor()) return;
    const elapsed = ts - lastDrawTs;
    if (!(elapsed > 0)) return;
    lastDrawTs = ts;
    framesSkipped = 0;
    const dt = Math.min(elapsed / 1000, MAX_DT);
    try { paintLive(active, true, dt, ts); } catch (err) { reportOnce('paint', err); }
    if (!running || destroyed || !active || paused || hidden) return;
    monitorFrame(elapsed);
  }

  function monitorFrame(elapsed) {
    if (qualityMode !== 'auto' || !(elapsed > 0) || elapsed > 250) return;
    if (monWarmup > 0) { monWarmup--; return; }
    monSamples.push(elapsed);
    const need = targetFps >= 50 ? 36 : 18;
    if (monSamples.length < need) return;
    let sum = 0;
    for (let i = 0; i < monSamples.length; i++) sum += monSamples[i];
    const avg = sum / monSamples.length;
    monSamples.length = 0;
    const budget = 1000 / targetFps;
    if (avg > budget * 1.35) {
      monSlowWindows++;
      if (monSlowWindows >= 2) {
        monSlowWindows = 0;
        autoDegrade();
      }
    } else {
      monSlowWindows = 0;
    }
  }

  function autoDegrade() {
    if (destroyed || !active || qualityMode !== 'auto') return;
    refreshDeviceFlags();
    if (actualQuality === 'high') {
      if (autoResScale > 0.85) autoResScale = 0.8;
      else { actualQuality = 'low'; autoResScale = 1; }
    } else if (autoResScale > 0.76) {
      autoResScale = 0.75;
    } else {
      return;
    }
    targetFps = computeTargetFps();
    monSamples.length = 0;
    monSlowWindows = 0;
    monWarmup = 10;
    refreshBackingAndRepaint();
  }

  /* ---------- 尺寸与可见性 ---------- */
  function measureLayout() {
    let w = 0;
    let h = 0;
    try {
      if (typeof canvas.getBoundingClientRect === 'function') {
        const r = canvas.getBoundingClientRect();
        w = r.width;
        h = r.height;
      }
    } catch (_) { /* ignore */ }
    return { w, h };
  }

  function applyCssSize(w, h) {
    const nw = Number.isFinite(w) ? Math.max(0, w) : 0;
    const nh = Number.isFinite(h) ? Math.max(0, h) : 0;
    if (Math.abs(nw - cssW) <= 0.01 && Math.abs(nh - cssH) <= 0.01) return;
    cssW = nw;
    cssH = nh;
    if (cssW <= 0 || cssH <= 0) {
      stopLoop();
      return;
    }
    if (!active) {
      syncBacking(cssW, cssH);
      paintEmpty();
      return;
    }
    if (hidden) return;
    monWarmup = Math.max(monWarmup, 6);
    refreshBackingAndRepaint();
    if (!paused) startLoop();
  }

  function onVisibilityChange() {
    if (destroyed) return;
    const isHidden = !!(doc && doc.hidden);
    if (isHidden === hidden) return;
    hidden = isHidden;
    if (hidden) {
      stopLoop();
      return;
    }
    lastDrawTs = null;
    framesSkipped = 0;
    prevRafTs = null;
    monSamples.length = 0;
    monSlowWindows = 0;
    monWarmup = 12;
    if (!active) {
      const m = measureLayout();
      if (m.w > 0 && m.h > 0) applyCssSize(m.w, m.h);
      return;
    }
    const m = measureLayout();
    if (m.w > 0 && m.h > 0) applyCssSize(m.w, m.h);
    // 恢复时立刻画一帧完整静帧，再启动循环，避免空白闪烁与时间跳变
    paintIdleSafe();
    if (!paused) startLoop();
  }

  /* ---------- 资源切换 ---------- */
  async function load(config, initialProgress = 0) {
    if (destroyed) return false;
    const mySeq = ++loadSeq;
    const norm = normalizeConfig(config, false);
    if (!norm) {
      console.warn('[stage] load ignored: invalid config');
      return false;
    }
    const deadline = nowMs() + LOAD_TIMEOUT;

    // 1) 新图片全部先加载并解码，旧场景保持运行
    const imgMap = await loadImagesFor(norm.art, deadline, true);
    if (destroyed || mySeq !== loadSeq) return false;

    const images = {};
    let main = null;
    for (const name of norm.art) {
      const img = imgMap.get(name);
      if (img) {
        images[name] = img;
        if (name === norm.main) main = img;
      }
    }
    if (main && norm.alias) images[norm.id] = main;
    if (!main) console.warn('[stage] main image failed, using solid fallback:', norm.id);

    // 2) 主图成功才加载图层；任何一层失败只跳过该层
    let layers = [];
    if (main && norm.layers.length) {
      const remaining = deadline - nowMs();
      if (remaining > 0) {
        const entries = await Promise.all(norm.layers.map((name) => loadLayerInstance(name, remaining)));
        for (const entry of entries) if (entry) layers.push(entry);
      } else {
        console.warn('[stage] layer loading skipped: load timeout reached');
      }
    }
    if (destroyed || mySeq !== loadSeq) {
      disposeEntries(layers);
      return false;
    }

    // 3) 原子切换：释放旧实例与引用，清空输入并重置时间/进度
    const old = active;
    const state = createState(norm, images, main, layers, initialProgress, ctx, canvas);
    active = state;
    if (old) disposeState(old);
    stopLoop();
    lastDrawTs = null;
    framesSkipped = 0;
    prevRafTs = null;
    monSamples.length = 0;
    monSlowWindows = 0;
    monWarmup = 12;

    // 4) 切换后首帧同步渲染（即使暂停/隐藏）
    try { paintLive(state, false, 0, nowMs()); }
    catch (err) { reportOnce('paint', err); }
    if (!paused && !hidden && cssW > 0 && cssH > 0) startLoop();
    return !!main;
  }

  function prefetch(config) {
    if (destroyed) return;
    let norm = null;
    try { norm = normalizeConfig(config, true); } catch (_) { norm = null; }
    if (!norm) return;
    // 替换掉上一组预取，旧引用随旧 Map 释放
    const cache = new Map();
    prefetchCache = cache;
    for (const name of norm.art) {
      if (active && active.images && active.images[name]) continue;
      let p = loadImageRaw(name);
      p = p.catch((err) => {
        if (cache.get(name) === p) cache.delete(name);
        throw err;
      });
      p.catch(() => { /* 静默预取 */ });
      cache.set(name, p);
    }
  }

  /* ---------- 对外 API ---------- */
  function setProgress(value, immediate = false) {
    if (destroyed || !active) return;
    const n = Number(value);
    if (!Number.isFinite(n)) return;
    const st = active;
    const target = clamp01(n);
    st.progressTarget = target;
    if (immediate || paused || hidden) {
      st.progress = target;
      st.progressFrom = target;
      st.easing = false;
      if (paused && !hidden) paintIdleSafe();
      else if (!paused && !hidden) ensureRunningOrPaint();
      return;
    }
    st.progressFrom = st.progress;
    st.progressStart = st.t;
    st.easing = Math.abs(target - st.progress) > 1e-5;
    if (!st.easing) st.progress = target;
    ensureRunningOrPaint();
  }

  function getFrame() {
    return active ? active.frame : null;
  }

  function requestInteractionPaint() {
    if (destroyed || !active || hidden) return;
    if (paused) { paintIdleSafe(); return; }
    ensureRunningOrPaint();
  }

  function pointer(x, y, down, inside) {
    if (destroyed || !active) return;
    const p = active.pointer;
    const nx = Number(x);
    const ny = Number(y);
    if (Number.isFinite(nx)) p.x = nx;
    if (Number.isFinite(ny)) p.y = ny;
    if (down !== undefined) p.down = !!down;
    if (inside !== undefined) p.inside = !!inside;
    requestInteractionPaint();
  }

  function note(midi, velocity = 0.8) {
    if (destroyed || !active) return;
    const m = Number(midi);
    if (!Number.isFinite(m)) return;
    const v = Number(velocity);
    const notes = active.notes;
    expireNotes(notes, active.t);
    notes.push({ midi: m, t: active.t, velocity: Number.isFinite(v) ? clamp01(v) : 0.8 });
    if (notes.length > MAX_NOTES) notes.splice(0, notes.length - MAX_NOTES);
    requestInteractionPaint();
  }

  function send(type, data) {
    if (destroyed || !active) return;
    const list = active.layers.slice();
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (!entry || entry.disposed || !entry.inst) continue;
      const fn = entry.inst.event;
      if (typeof fn !== 'function') continue;
      try {
        const r = fn.call(entry.inst, type, data);
        if (r && typeof r.then === 'function') {
          r.then(undefined, (err) => reportOnce('event:' + entry.name, err));
        }
      } catch (err) {
        reportOnce('event:' + entry.name + ':' + String(type), err);
      }
    }
    requestInteractionPaint();
  }

  function setPaused(flag) {
    if (destroyed) return;
    const next = !!flag;
    if (paused === next) return;
    paused = next;
    if (paused) {
      stopLoop();
      if (active && !hidden) paintIdleSafe();
      return;
    }
    monSamples.length = 0;
    monSlowWindows = 0;
    monWarmup = Math.max(monWarmup, 10);
    if (active && !hidden) {
      paintIdleSafe();
      startLoop();
    }
  }

  function isPaused() {
    return paused;
  }

  function setQuality(mode) {
    if (destroyed) return;
    if (mode !== 'auto' && mode !== 'high' && mode !== 'low') {
      console.warn('[stage] setQuality ignored: expected "auto" | "high" | "low"');
      return;
    }
    refreshDeviceFlags();
    qualityMode = mode;
    evaluateQuality();
    monSamples.length = 0;
    monSlowWindows = 0;
    monWarmup = 10;
    refreshBackingAndRepaint();
    ensureRunningOrPaint();
  }

  function quality() {
    return actualQuality;
  }

  function onFrame(fn) {
    if (destroyed) return;
    if (typeof fn === 'function') onFrameCb = fn;
    else if (fn == null) onFrameCb = null;
    else {
      console.warn('[stage] onFrame expects a function or null');
      onFrameCb = null;
    }
  }

  /*
   * 终章明信片：独立离屏画布，16:9，t=3，still=true，quality='high'，无输入，
   * 临时加载相同配置的图片与图层实例，画一帧后释放临时层，不影响当前场景。
   */
  async function capture(config, initialProgress = 0, width = 1600) {
    const numW = Number(width);
    const W = Number.isFinite(numW) && numW >= 16 ? Math.min(4096, Math.round(numW)) : 1600;
    const H = Math.max(1, Math.round(W * 9 / 16));
    let cv = null;
    try { cv = doc ? doc.createElement('canvas') : null; } catch (_) { cv = null; }
    if (!cv) {
      try { cv = new OffscreenCanvas(W, H); } catch (_) { cv = null; }
    }
    if (!cv) throw new Error('[stage] capture: cannot create canvas');
    cv.width = W;
    cv.height = H;
    const c2d = typeof cv.getContext === 'function' ? cv.getContext('2d') : null;
    if (c2d) {
      try {
        c2d.save();
        c2d.setTransform(1, 0, 0, 1, 0, 0);
        c2d.fillStyle = FALLBACK_COLOR;
        c2d.fillRect(0, 0, cv.width, cv.height);
        c2d.restore();
      } catch (_) { /* ignore */ }
    }
    const norm = normalizeConfig(config, false);
    if (!norm || !c2d) {
      if (!norm) console.warn('[stage] capture: invalid config');
      return cv;
    }
    const p = clamp01Value(initialProgress, 0);
    const deadline = nowMs() + LOAD_TIMEOUT;
    let images = null;
    const layers = [];
    try {
      const imgMap = await loadImagesFor(norm.art, deadline, false);
      images = {};
      let main = null;
      for (const name of norm.art) {
        const img = imgMap.get(name);
        if (img) {
          images[name] = img;
          if (name === norm.main) main = img;
        }
      }
      if (main && norm.alias) images[norm.id] = main;
      if (!main) console.warn('[stage] capture: main image failed, using solid fallback:', norm.id);
      if (main && norm.layers.length) {
        const remaining = deadline - nowMs();
        if (remaining > 0) {
          const entries = await Promise.all(norm.layers.map((name) => loadLayerInstance(name, remaining)));
          for (const entry of entries) if (entry) layers.push(entry);
        }
      }
      const state = createState(norm, images, main, layers, p, c2d, cv);
      state.t = 3;
      paintState(state, { w: W, h: H, dpr: 1 }, {
        advance: false, dt: 0, still: true, quality: 'high', now: nowMs(), updateProgress: false
      });
    } catch (err) {
      reportOnce('capture', err);
    } finally {
      disposeEntries(layers);
      if (images) { images = null; }
    }
    return cv;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    loadSeq++;
    stopLoop();
    if (ro) {
      try { ro.disconnect(); } catch (_) { /* ignore */ }
      ro = null;
    }
    if (doc && visHandler) {
      try { doc.removeEventListener('visibilitychange', visHandler); } catch (_) { /* ignore */ }
    }
    if (win && resizeHandler) {
      try { win.removeEventListener('resize', resizeHandler); } catch (_) { /* ignore */ }
    }
    visHandler = null;
    resizeHandler = null;
    onFrameCb = null;
    prefetchCache = null;
    if (active) {
      const old = active;
      active = null;
      disposeState(old);
    }
    loggedErrors.clear();
  }

  /* ---------- 初始化 ---------- */
  refreshDeviceFlags();
  evaluateQuality();

  // 初始尺寸与底色（不假设外层画过任何东西）
  const initRect = measureLayout();
  cssW = Math.max(0, initRect.w);
  cssH = Math.max(0, initRect.h);
  if (cssW > 0 && cssH > 0) {
    syncBacking(cssW, cssH);
    paintEmpty();
  }

  if (win && typeof win.ResizeObserver === 'function') {
    try {
      ro = new win.ResizeObserver((entries) => {
        if (destroyed) return;
        const entry = entries && entries[entries.length - 1];
        if (!entry) return;
        const cr = entry.contentRect;
        if (cr) applyCssSize(cr.width, cr.height);
        else {
          const m = measureLayout();
          applyCssSize(m.w, m.h);
        }
      });
      ro.observe(canvas);
    } catch (_) { ro = null; }
  }
  if (win && typeof win.addEventListener === 'function') {
    resizeHandler = () => {
      if (destroyed) return;
      const m = measureLayout();
      if (Math.abs(m.w - cssW) <= 0.01 && Math.abs(m.h - cssH) <= 0.01) {
        // CSS 尺寸未变但 DPR 可能随缩放改变
        if (cssW > 0 && cssH > 0) {
          const dpr = computeEffectiveDpr(cssW, cssH);
          const bw = Math.max(1, Math.round(cssW * dpr));
          const bh = Math.max(1, Math.round(cssH * dpr));
          if (bw !== canvas.width || bh !== canvas.height) refreshBackingAndRepaint();
        }
        return;
      }
      applyCssSize(m.w, m.h);
    };
    win.addEventListener('resize', resizeHandler, { passive: true });
  }
  if (doc && typeof doc.addEventListener === 'function') {
    visHandler = onVisibilityChange;
    doc.addEventListener('visibilitychange', visHandler);
  }

  return {
    load,
    prefetch,
    setProgress,
    getFrame,
    pointer,
    note,
    send,
    setPaused,
    isPaused,
    setQuality,
    quality,
    onFrame,
    capture,
    destroy
  };
}
