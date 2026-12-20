/*
 * The Possible Reader — end-of-story literary postcard.
 * Dependency-free Canvas 2D compositor. Everything happens in the browser;
 * the visitor's picture and words never leave this tab.
 */

const W = 1800;
const SIDE = 72;
const TOP = 68;
const MAT = 12;
const PHOTO_W = W - (SIDE + MAT) * 2; // 1632
const PHOTO_H = Math.round((PHOTO_W * 9) / 16); // 918
const MOUNT_W = PHOTO_W + MAT * 2;
const MOUNT_H = PHOTO_H + MAT * 2;
const LEFT = 144;
const RIGHT = W - LEFT;
const LETTER_X = LEFT + 2;
const LETTER_W = 1104;
const BOTTOM_PAD = 108;

const SAL_SIZE = 56;
const SAL_TRACK = 2;
const SAL_OFFSET = 92;
const BODY_SIZE = 52;
const BODY_TRACK = 1.5;
const BODY_LINE = 94;
const BODY_OFFSET = 114;
const BODY_BASELINE = Math.round((BODY_LINE - BODY_SIZE) / 2 + BODY_SIZE * 0.86);

const STAMP_W = 168;
const STAMP_H = 212;
const STAMP_SCALE = 3;
const STAMP_ZOOM = 1.14;
const STAMP_ROT = -0.055;
const STAMP_CX = 1532;
const STAMP_CY_OFFSET = 178;
const POSTMARK = { cx: 1386, cyOffset: 160, r: 76, turn: -0.1 };

const INK = "#2d2721";
const SOFT_INK = "#6f6254";
const CINNABAR = "#9a4533";
const STAMP_INK = "#8d3b2c";
const STAMP_CREAM = "rgba(250,244,230,0.94)";
const STAMP_DIM = "rgba(250,244,230,0.56)";

const FONT_KAI =
  'ReaderKai, "Kaiti SC", "STKaiti", "KaiTi", "Kaiti TC", "DFKai-SB", "FangSong", "Songti SC", "Noto Serif SC", "Noto Serif CJK SC", "SimSun", "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", serif';
const FONT_SERIF =
  'ReaderSerif, "Songti SC", "STSong", "Noto Serif SC", "Noto Serif CJK SC", "SimSun", "Source Han Serif SC", serif';
const FONT_LATIN = 'Newsreader, "Iowan Old Style", Georgia, "Times New Roman", serif';

const CHAPTERS = {
  field: { num: "01", en: "FIELD", zh: "麦田里的糖", face: "#94612f" },
  lane: { num: "02", en: "LANE", zh: "雾里的故事", face: "#4f6667" },
  sea: { num: "03", en: "SEA", zh: "面向落日的人", face: "#9a5c45" },
  room: { num: "04", en: "ROOM", zh: "阳光正好的琴房", face: "#7d7048" },
  lamp: { num: "05", en: "LAMP", zh: "一盏灯", face: "#3e4a68" }
};

const TAU = Math.PI * 2;
const NO_START = new Set(
  Array.from("，。、；：？！）］｝〕〉》」』】〙〗〟’”｠»…‥—～·・．,.!?;:%)]}>%‰℃")
);
const NO_END = new Set(Array.from("（［｛〔〈《「『【〙〖〟‘“｠«([{<"));
const LATIN_CORE = /^[A-Za-z0-9\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/u;
const WORD_JOINERS = new Set(Array.from("'’-_.:/@#&+~"));

const SEGMENTER = (() => {
  try {
    return typeof Intl !== "undefined" && Intl.Segmenter
      ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
      : null;
  } catch {
    return null;
  }
})();

let stationeryPromise = null;
let grainTile = null;

// ---------------------------------------------------------------------------
// Small utilities

function quiet(promise) {
  return Promise.resolve(promise).catch(() => null);
}

function withTimeout(promise, fallback, ms) {
  return new Promise(resolve => {
    let done = false;
    const finish = value => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(fallback), ms);
    Promise.resolve(promise).then(finish, () => finish(fallback));
  });
}

function loadStationery() {
  if (!stationeryPromise) {
    stationeryPromise = new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("stationery unavailable"));
      img.src = new URL("../assets/stationery.webp", import.meta.url).href;
    });
    stationeryPromise.catch(() => {
      stationeryPromise = null;
    });
  }
  return stationeryPromise;
}

function ensureFonts(sample) {
  try {
    if (!document.fonts || typeof document.fonts.load !== "function") return Promise.resolve();
    const chars = (sample || "") + "致你。终章";
    const load = (spec, text) => {
      try {
        return Promise.resolve(document.fonts.load(spec, text)).catch(() => []);
      } catch {
        return Promise.resolve([]);
      }
    };
    return Promise.all([
      load('400 52px "ReaderKai"', chars),
      load('400 42px "ReaderSerif"', "可能读者终章" + chars),
      load('400 18px "Newsreader"', "The Possible Reader 0123456789"),
      load('500 18px "Newsreader"', "The Possible Reader FIELD 0123456789"),
      load('600 14px "Newsreader"', "THE POSSIBLE READER 0123456789"),
      load('400 26px "Newsreader"', "0123456789.")
    ]);
  } catch {
    return Promise.resolve();
  }
}

function rngFrom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function pad2(n) {
  return n < 10 ? "0" + n : String(n);
}

function formatDate(date) {
  let when = null;
  if (date instanceof Date) when = new Date(date.getTime());
  else if (date !== undefined && date !== null) when = new Date(date);
  if (!when || !Number.isFinite(when.getTime())) when = new Date();
  return (
    String(when.getFullYear()).padStart(4, "0") +
    "." +
    pad2(when.getMonth() + 1) +
    "." +
    pad2(when.getDate())
  );
}

function resolveChapter(id, title) {
  const key = typeof id === "string" ? id.trim().toLowerCase() : "";
  const known = CHAPTERS[key];
  const cleanTitle =
    typeof title === "string" && title.replace(/\s+/g, " ").trim()
      ? title.replace(/\s+/g, " ").trim()
      : known
        ? known.zh
        : "终章";
  if (known) return { key, num: known.num, en: known.en, face: known.face, title: cleanTitle };
  const fallbackEn =
    key.replace(/[^a-z0-9]+/g, " ").trim().toUpperCase().slice(0, 12) || "CHAPTER";
  return { key: "field", num: "00", en: fallbackEn, face: "#6d5c4a", title: cleanTitle };
}

// ---------------------------------------------------------------------------
// Graphemes, kinsoku and wrapping

function splitGraphemes(text) {
  if (!text) return [];
  if (SEGMENTER) {
    const out = [];
    for (const part of SEGMENTER.segment(text)) out.push(part.segment);
    return out;
  }
  const out = [];
  let joinNext = false;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    const mark =
      (cp >= 0x300 && cp <= 0x36f) ||
      (cp >= 0x1ab0 && cp <= 0x1aff) ||
      (cp >= 0x1dc0 && cp <= 0x1dff) ||
      (cp >= 0x20d0 && cp <= 0x20ff) ||
      (cp >= 0xfe00 && cp <= 0xfe0f) ||
      (cp >= 0xfe20 && cp <= 0xfe2f) ||
      (cp >= 0x1f3fb && cp <= 0x1f3ff) ||
      cp === 0x200d ||
      cp === 0x20e3;
    const prev = out.length ? out[out.length - 1] : "";
    const prevCp = prev ? prev.codePointAt(0) : 0;
    const riPair =
      cp >= 0x1f1e6 &&
      cp <= 0x1f1ff &&
      prevCp >= 0x1f1e6 &&
      prevCp <= 0x1f1ff &&
      Array.from(prev).length === 1;
    if (out.length && (mark || joinNext || riPair)) out[out.length - 1] += ch;
    else out.push(ch);
    joinNext = cp === 0x200d;
  }
  return out;
}

function normalizeVisitorText(raw) {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/^[\s\uFEFF]+|[\s\uFEFF]+$/g, "");
}

function tokenize(line) {
  const gs = splitGraphemes(line);
  const units = [];
  let word = "";
  const flushWord = () => {
    if (word) {
      units.push({ type: "word", text: word });
      word = "";
    }
  };
  for (let i = 0; i < gs.length; i++) {
    const g = gs[i];
    if (LATIN_CORE.test(g)) {
      word += g;
      continue;
    }
    if (word && WORD_JOINERS.has(g) && i + 1 < gs.length && LATIN_CORE.test(gs[i + 1])) {
      word += g;
      continue;
    }
    flushWord();
    if (g === " " || g === "\t") units.push({ type: "space", text: " " });
    else units.push({ type: "char", text: g });
  }
  flushWord();
  return units;
}

function buildClusters(line) {
  const units = tokenize(line);
  const clusters = [];
  let open = "";
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.type === "space") {
      if (open) {
        clusters.push({ type: "word", text: open });
        open = "";
      }
      clusters.push(u);
      continue;
    }
    let text = open + u.text;
    open = "";
    if (u.type === "char" && NO_END.has(u.text)) {
      open = text;
      continue;
    }
    while (i + 1 < units.length && units[i + 1].type === "char" && NO_START.has(units[i + 1].text)) {
      text += units[i + 1].text;
      i++;
    }
    clusters.push({ type: "word", text });
  }
  if (open) {
    if (clusters.length && clusters[clusters.length - 1].type !== "space") {
      clusters[clusters.length - 1].text += open;
    } else {
      clusters.push({ type: "word", text: open });
    }
  }
  for (let i = 1; i < clusters.length; i++) {
    const c = clusters[i];
    if (c.type !== "word") continue;
    const first = splitGraphemes(c.text)[0];
    if (!NO_START.has(first)) continue;
    let j = i - 1;
    while (j >= 0 && clusters[j].type === "space") j--;
    if (j >= 0) {
      clusters[j].text += c.text;
      clusters.splice(i, 1);
      i--;
    }
  }
  return clusters;
}

function splitCluster(text, maxWidth, measure) {
  const gs = splitGraphemes(text);
  const parts = [];
  let cur = "";
  for (const g of gs) {
    const candidate = cur + g;
    if (cur && measure(candidate) > maxWidth + 0.05) {
      parts.push(cur);
      cur = g;
    } else {
      cur = candidate;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

function wrapParagraph(line, maxWidth, measure) {
  const clusters = buildClusters(line);
  const out = [];
  let cur = "";
  let curWidth = 0;
  const flush = () => {
    const trimmed = cur.replace(/ +$/g, "");
    if (trimmed) out.push(trimmed);
    cur = "";
    curWidth = 0;
  };
  for (const c of clusters) {
    if (c.type === "space") {
      if (!cur || cur.endsWith(" ")) continue;
      cur += " ";
      curWidth += measure(" ");
      continue;
    }
    const w = measure(c.text);
    if (cur && curWidth + w > maxWidth + 0.05) flush();
    if (!cur && w > maxWidth + 0.05) {
      const parts = splitCluster(c.text, maxWidth, measure);
      for (let i = 0; i < parts.length - 1; i++) out.push(parts[i]);
      cur = parts[parts.length - 1];
      curWidth = measure(cur);
      continue;
    }
    cur += c.text;
    curWidth += w;
  }
  flush();
  return out.length ? out : [""];
}

function wrapVisitorText(text, maxWidth, measure) {
  if (!text) return [];
  const lines = [];
  for (const paragraph of text.split("\n")) {
    if (!paragraph.trim()) {
      lines.push({ text: "", width: 0 });
      continue;
    }
    for (const part of wrapParagraph(paragraph, maxWidth, measure)) {
      lines.push({ text: part, width: part ? measure(part) : 0 });
    }
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Canvas helpers

function setLetterSpacing(ctx, value) {
  try {
    ctx.letterSpacing = value;
  } catch {
    /* Older engines simply draw without tracking. */
  }
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function addCircle(ctx, x, y, r) {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, TAU);
}

function trackedMetrics(ctx, text, tracking) {
  setLetterSpacing(ctx, "0px");
  const gs = splitGraphemes(text);
  const widths = gs.map(g => ctx.measureText(g).width);
  const sum = widths.reduce((a, b) => a + b, 0);
  return { gs, widths, sum, total: sum + tracking * Math.max(0, gs.length - 1) };
}

function trackedWidth(ctx, text, tracking) {
  return trackedMetrics(ctx, text, tracking).total;
}

function fitTracking(ctx, text, tracking, maxWidth) {
  const m = trackedMetrics(ctx, text, tracking);
  if (m.total <= maxWidth || m.gs.length < 2) return tracking;
  return Math.max(0.2, (maxWidth - m.sum) / (m.gs.length - 1));
}

function drawTracked(ctx, text, x, y, tracking, align, color) {
  setLetterSpacing(ctx, "0px");
  if (color) ctx.fillStyle = color;
  const { gs, widths, total } = trackedMetrics(ctx, text, tracking);
  let cursor = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
  ctx.textAlign = "left";
  for (let i = 0; i < gs.length; i++) {
    ctx.fillText(gs[i], cursor, y);
    cursor += widths[i] + tracking;
  }
  return total;
}

function arcText(ctx, text, radius, centerAngle, span, font, color, tracking) {
  setLetterSpacing(ctx, "0px");
  const chars = splitGraphemes(text);
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const widths = chars.map(ch => ctx.measureText(ch).width);
  const sum = widths.reduce((a, b) => a + b, 0);
  let gap = tracking;
  if (span && chars.length > 1) {
    gap = Math.max(0.4, Math.min(6.5, (radius * span - sum) / (chars.length - 1)));
  }
  const total = sum + gap * Math.max(0, chars.length - 1);
  let travelled = -total / 2;
  for (let i = 0; i < chars.length; i++) {
    const d = travelled + widths[i] / 2;
    const upper = centerAngle < 0;
    const theta = upper ? centerAngle + d / radius : centerAngle - d / radius;
    const rot = upper ? theta + Math.PI / 2 : theta - Math.PI / 2;
    ctx.save();
    ctx.translate(Math.cos(theta) * radius, Math.sin(theta) * radius);
    ctx.rotate(rot);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
    travelled += widths[i] + gap;
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Paper and photograph

function getGrainTile() {
  if (grainTile !== null) return grainTile;
  const size = 192;
  const tile = document.createElement("canvas");
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext("2d");
  if (!ctx) {
    grainTile = false;
    return grainTile;
  }
  const data = ctx.createImageData(size, size);
  const rng = rngFrom(0x51a7c0de);
  for (let i = 0; i < data.data.length; i += 4) {
    const r = rng();
    if (r < 0.44) {
      data.data[i] = 88;
      data.data[i + 1] = 67;
      data.data[i + 2] = 42;
      data.data[i + 3] = Math.floor(rng() * 17);
    } else if (r > 0.5) {
      data.data[i] = 255;
      data.data[i + 1] = 251;
      data.data[i + 2] = 239;
      data.data[i + 3] = Math.floor(rng() * 20);
    }
  }
  ctx.putImageData(data, 0, 0);
  grainTile = tile;
  return grainTile;
}

function paintPaper(ctx, height, stationery) {
  const base = ctx.createLinearGradient(0, 0, W, height);
  base.addColorStop(0, "#f6f0e4");
  base.addColorStop(0.52, "#f2ebde");
  base.addColorStop(1, "#ece3d3");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, height);

  if (stationery && stationery.naturalWidth) {
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = 0.54;
    const tile = 300;
    let row = 0;
    for (let y = -16; y < height; y += tile, row++) {
      for (let x = -18 + (row % 2 ? 21 : 0); x < W; x += tile) {
        ctx.drawImage(stationery, x, y, tile, tile);
      }
    }
    ctx.restore();
  }

  // Quiet mottling, like paper kept in a drawer.
  const rng = rngFrom(0x2f6e9a11);
  ctx.save();
  for (let i = 0; i < 10; i++) {
    const x = rng() * W;
    const y = rng() * height;
    const r = 190 + rng() * 330;
    const light = i % 2 === 0;
    const wash = ctx.createRadialGradient(x, y, 0, x, y, r);
    wash.addColorStop(0, light ? "rgba(255,252,242,0.17)" : "rgba(132,104,62,0.042)");
    wash.addColorStop(1, "rgba(255,252,242,0)");
    ctx.fillStyle = wash;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.restore();

  const grain = getGrainTile();
  if (grain) {
    ctx.save();
    const pattern = ctx.createPattern(grain, "repeat");
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, W, height);
    }
    ctx.restore();
  }

  // Paper fibres.
  ctx.save();
  ctx.lineCap = "round";
  const fibre = rngFrom(0x71c3e5a9);
  for (let i = 0; i < 210; i++) {
    const x = fibre() * W;
    const y = fibre() * height;
    const len = 8 + fibre() * fibre() * 54;
    const angle = fibre() * TAU;
    const bend = (fibre() - 0.5) * len * 0.66;
    const pale = fibre() > 0.46;
    ctx.strokeStyle = pale
      ? "rgba(255,253,245," + (0.07 + fibre() * 0.09).toFixed(3) + ")"
      : "rgba(98,75,43," + (0.026 + fibre() * 0.045).toFixed(3) + ")";
    ctx.lineWidth = 0.55 + fibre() * 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(angle) * len * 0.5 - Math.sin(angle) * bend,
      y + Math.sin(angle) * len * 0.5 + Math.cos(angle) * bend,
      x + Math.cos(angle) * len,
      y + Math.sin(angle) * len
    );
    ctx.stroke();
  }
  ctx.restore();

  // Gentle age along the cut edges.
  const edges = [
    [ctx.createLinearGradient(0, 0, 0, 36), 0, 0, W, 36, "rgba(104,80,46,0.055)"],
    [ctx.createLinearGradient(0, height - 44, 0, height), 0, height - 44, W, 44, "rgba(92,70,38,0.07)"],
    [ctx.createLinearGradient(0, 0, 30, 0), 0, 0, 30, height, "rgba(100,78,44,0.05)"],
    [ctx.createLinearGradient(W - 30, 0, W, 0), W - 30, 0, 30, height, "rgba(100,78,44,0.055)"]
  ];
  for (const [grad, x, y, w, h, edgeColor] of edges) {
    grad.addColorStop(0, edgeColor);
    grad.addColorStop(1, "rgba(104,80,46,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
  }
}

function drawCover(ctx, source, dx, dy, dw, dh) {
  const sw = source.width;
  const sh = source.height;
  const targetRatio = dw / dh;
  const sourceRatio = sw / sh;
  let sx = 0;
  let sy = 0;
  let cw = sw;
  let ch = sh;
  if (sourceRatio > targetRatio) {
    cw = sh * targetRatio;
    sx = (sw - cw) / 2;
  } else if (sourceRatio < targetRatio) {
    ch = sw / targetRatio;
    sy = (sh - ch) / 2;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, sx, sy, cw, ch, dx, dy, dw, dh);
}

function paintPhoto(ctx, snapshot, layout) {
  const { mountX, mountY, mountW, mountH, photoX, photoY, photoW, photoH } = layout;

  ctx.save();
  ctx.fillStyle = "#fdfaf3";
  ctx.shadowColor = "rgba(58,42,24,0.24)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  ctx.fillRect(mountX, mountY, mountW, mountH);
  ctx.restore();

  ctx.save();
  ctx.fillStyle = "#fdfaf3";
  ctx.shadowColor = "rgba(58,42,24,0.13)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  ctx.fillRect(mountX, mountY, mountW, mountH);
  ctx.restore();

  const shade = ctx.createLinearGradient(0, mountY, 0, mountY + mountH);
  shade.addColorStop(0, "#fffdf7");
  shade.addColorStop(1, "#faf5ea");
  ctx.fillStyle = shade;
  ctx.fillRect(mountX, mountY, mountW, mountH);

  ctx.save();
  ctx.beginPath();
  ctx.rect(photoX, photoY, photoW, photoH);
  ctx.clip();
  drawCover(ctx, snapshot, photoX, photoY, photoW, photoH);
  ctx.restore();

  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(38,32,24,0.24)";
  ctx.strokeRect(photoX + 0.5, photoY + 0.5, photoW - 1, photoH - 1);
  ctx.strokeStyle = "rgba(84,65,42,0.2)";
  ctx.strokeRect(mountX + 0.5, mountY + 0.5, mountW - 1, mountH - 1);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Chapter stamps

function brushWave(ctx, x1, x2, y, amp) {
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.quadraticCurveTo((x1 + x2) / 2, y - amp, x2, y);
  ctx.stroke();
}

function wheatStalk(ctx, baseX, baseY, tipX, tipY, bow, scale) {
  const midX = (baseX + tipX) / 2 + bow;
  const midY = (baseY + tipY) / 2 + 4;
  const point = t => {
    const u = 1 - t;
    return [u * u * baseX + 2 * u * t * midX + t * t * tipX, u * u * baseY + 2 * u * t * midY + t * t * tipY];
  };
  ctx.strokeStyle = STAMP_DIM;
  ctx.lineWidth = 1.3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(baseX, baseY);
  ctx.quadraticCurveTo(midX, midY, tipX, tipY);
  ctx.stroke();

  ctx.fillStyle = STAMP_CREAM;
  const grains = 6;
  for (let i = 0; i < grains; i++) {
    const t = 0.64 + (i / (grains - 1)) * 0.36;
    const [px, py] = point(t);
    const [qx, qy] = point(Math.min(1, t + 0.04));
    const ang = Math.atan2(qy - py, qx - px);
    const k = scale * (1.08 - i * 0.075);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(px + Math.cos(ang + side * 0.95) * 2.5 * k, py + Math.sin(ang + side * 0.95) * 2.5 * k);
      ctx.rotate(ang + side * 0.42);
      ctx.fillStyle = STAMP_CREAM;
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.6 * k, 1.65 * k, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = STAMP_CREAM;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(2.8 * k, 0);
      ctx.lineTo(7.2 * k, side * 0.9);
      ctx.stroke();
      ctx.restore();
    }
  }
  const [tx, ty] = point(1);
  const [bx, by] = point(0.93);
  ctx.save();
  ctx.translate(tx, ty);
  ctx.rotate(Math.atan2(ty - by, tx - bx));
  ctx.fillStyle = STAMP_CREAM;
  ctx.beginPath();
  ctx.ellipse(0, -0.4 * scale, 3.3 * scale, 1.6 * scale, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function motifField(ctx) {
  ctx.save();
  ctx.strokeStyle = STAMP_DIM;
  ctx.lineWidth = 1.25;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(27, 131);
  ctx.quadraticCurveTo(58, 126, 86, 130);
  ctx.quadraticCurveTo(114, 134, 142, 128);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(27, 145);
  ctx.quadraticCurveTo(66, 139, 102, 144);
  ctx.quadraticCurveTo(124, 147, 142, 143);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(27, 157);
  ctx.quadraticCurveTo(72, 151, 142, 156);
  ctx.stroke();

  // A low sun over the field.
  ctx.strokeStyle = STAMP_CREAM;
  ctx.fillStyle = STAMP_CREAM;
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.arc(115, 80, 11.5, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(115, 80, 5.6, 0, TAU);
  ctx.fill();
  ctx.lineWidth = 1.25;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.18;
    ctx.beginPath();
    ctx.moveTo(115 + Math.cos(a) * 15.3, 80 + Math.sin(a) * 15.3);
    ctx.lineTo(115 + Math.cos(a) * 20, 80 + Math.sin(a) * 20);
    ctx.stroke();
  }

  wheatStalk(ctx, 54, 160, 44, 97, -6, 0.92);
  wheatStalk(ctx, 82, 161, 84, 76, 4, 1.04);
  wheatStalk(ctx, 109, 160, 121, 111, 8, 0.9);
  ctx.restore();
}

function motifLane(ctx) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Mist gathering at the mouth of the lane.
  ctx.strokeStyle = STAMP_DIM;
  ctx.lineWidth = 1.4;
  brushWave(ctx, 27, 43, 85, 2);
  brushWave(ctx, 29, 45, 93, 1.6);
  brushWave(ctx, 65, 82, 75, 2);
  brushWave(ctx, 89, 105, 75, 2);
  brushWave(ctx, 74, 94, 82.5, 1.6);

  // Moon gate.
  ctx.strokeStyle = STAMP_CREAM;
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.arc(84, 106, 40, 0, TAU);
  ctx.stroke();

  // Ground inside the gate.
  ctx.strokeStyle = STAMP_DIM;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(54, 136);
  ctx.quadraticCurveTo(84, 131, 114, 136);
  ctx.stroke();
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(68, 142);
  ctx.quadraticCurveTo(72, 141, 76, 142);
  ctx.moveTo(88, 143.5);
  ctx.quadraticCurveTo(92, 142.5, 96, 143.5);
  ctx.stroke();

  // A single traveller under an umbrella.
  ctx.fillStyle = STAMP_CREAM;
  ctx.strokeStyle = STAMP_CREAM;
  ctx.beginPath();
  ctx.arc(84, 104, 15.5, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(84, 88.5);
  ctx.lineTo(84, 84.5);
  ctx.moveTo(84, 104);
  ctx.lineTo(84, 111);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(80.5, 107);
  ctx.lineTo(87.5, 107);
  ctx.lineTo(90, 125);
  ctx.lineTo(78, 125);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(81.5, 125);
  ctx.lineTo(80.5, 134);
  ctx.moveTo(86.5, 125);
  ctx.lineTo(87.5, 134);
  ctx.stroke();

  // An old branch leaning over the gate.
  ctx.strokeStyle = STAMP_CREAM;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(144, 62);
  ctx.quadraticCurveTo(128, 54, 111, 64);
  ctx.stroke();
  ctx.fillStyle = STAMP_CREAM;
  for (const [lx, ly, angle, len] of [
    [134, 56, -0.55, 5.2],
    [125, 55.5, -0.25, 4.8],
    [117, 59.5, 0.55, 5],
    [131, 64, 0.95, 4.4],
    [140, 65, 0.8, 4.2]
  ]) {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.ellipse(0, 0, len, 1.75, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function motifSea(ctx) {
  ctx.save();
  const hz = 108;
  const sx = 102;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.fillStyle = STAMP_CREAM;
  ctx.strokeStyle = STAMP_CREAM;

  // The sun resting on the horizon.
  ctx.beginPath();
  ctx.arc(sx, hz, 16, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.3;
  for (const a of [-Math.PI + 0.34, -Math.PI + 0.76, -Math.PI / 2, -0.76, -0.34]) {
    ctx.beginPath();
    ctx.moveTo(sx + Math.cos(a) * 20, hz + Math.sin(a) * 20);
    ctx.lineTo(sx + Math.cos(a) * 25.5, hz + Math.sin(a) * 25.5);
    ctx.stroke();
  }
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(26, hz);
  ctx.lineTo(142, hz);
  ctx.stroke();

  // Light broken on the water.
  ctx.lineWidth = 1.9;
  for (const [y, half] of [
    [114, 12],
    [121.5, 7],
    [129, 10],
    [137, 5.5],
    [145, 8],
    [152.5, 4]
  ]) {
    ctx.beginPath();
    ctx.moveTo(sx - half, y);
    ctx.lineTo(sx + half, y);
    ctx.stroke();
  }

  // Small waves.
  ctx.strokeStyle = STAMP_DIM;
  ctx.lineWidth = 1.3;
  brushWave(ctx, 31, 73, 150, 2.4);
  brushWave(ctx, 112, 141, 155, 2);
  brushWave(ctx, 40, 88, 159, 2);
  brushWave(ctx, 118, 142, 164, 1.7);

  // Shore and the one who watches the sun.
  ctx.strokeStyle = STAMP_DIM;
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.moveTo(27, 143);
  ctx.quadraticCurveTo(44, 138.5, 68, 143);
  ctx.stroke();
  ctx.fillStyle = STAMP_CREAM;
  ctx.strokeStyle = STAMP_CREAM;
  ctx.beginPath();
  ctx.arc(57, 101, 4.1, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(53.2, 106.2);
  ctx.lineTo(60.8, 106.2);
  ctx.lineTo(63, 127);
  ctx.quadraticCurveTo(57, 130, 51, 127);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(60, 107.5);
  ctx.quadraticCurveTo(65, 105.5, 68.5, 109);
  ctx.stroke();
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(54.6, 128);
  ctx.lineTo(54.6, 142);
  ctx.moveTo(59.4, 128);
  ctx.lineTo(59.4, 142);
  ctx.stroke();

  // Two distant birds.
  ctx.strokeStyle = STAMP_DIM;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(43, 86);
  ctx.quadraticCurveTo(46, 83.5, 48.5, 86);
  ctx.quadraticCurveTo(51, 83.5, 54, 86);
  ctx.moveTo(53.5, 78.5);
  ctx.quadraticCurveTo(55.8, 76.6, 57.8, 78.5);
  ctx.quadraticCurveTo(59.8, 76.6, 62, 78.5);
  ctx.stroke();
  ctx.restore();
}

function motifRoom(ctx, chap) {
  ctx.save();
  const face = chap.face;
  const cream = "rgba(250,244,230,0.95)";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Floor line.
  ctx.strokeStyle = STAMP_DIM;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(27, 152);
  ctx.lineTo(143, 152);
  ctx.stroke();

  // Sunlight falling across the room.
  ctx.fillStyle = "rgba(250,244,230,0.15)";
  ctx.beginPath();
  ctx.moveTo(45, 88);
  ctx.lineTo(81, 88);
  ctx.lineTo(128, 152);
  ctx.lineTo(76, 152);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(250,244,230,0.09)";
  ctx.beginPath();
  ctx.moveTo(61, 112);
  ctx.lineTo(81, 112);
  ctx.lineTo(120, 152);
  ctx.lineTo(96, 152);
  ctx.closePath();
  ctx.fill();

  // Tall window.
  ctx.strokeStyle = STAMP_CREAM;
  ctx.lineWidth = 1.75;
  ctx.strokeRect(40, 58, 41, 54);
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(60.5, 58);
  ctx.lineTo(60.5, 112);
  ctx.moveTo(40, 85);
  ctx.lineTo(81, 85);
  ctx.stroke();
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(36.5, 116);
  ctx.lineTo(84.5, 116);
  ctx.stroke();

  // Upright piano in the light.
  ctx.fillStyle = cream;
  roundedRectPath(ctx, 88, 94, 47, 47, 2);
  ctx.fill();
  ctx.fillStyle = face;
  ctx.fillRect(88, 100.5, 47, 1.2);
  ctx.fillRect(100, 104, 17, 11.5);
  ctx.strokeStyle = cream;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(103, 107.8);
  ctx.lineTo(114, 107.8);
  ctx.moveTo(103, 110.5);
  ctx.lineTo(111, 110.5);
  ctx.moveTo(103, 113);
  ctx.lineTo(114, 113);
  ctx.stroke();
  ctx.fillStyle = face;
  roundedRectPath(ctx, 91, 119, 41, 14, 1.2);
  ctx.fill();
  ctx.fillStyle = cream;
  ctx.fillRect(92.5, 121.2, 38, 10.2);
  ctx.fillStyle = face;
  for (const x of [96.4, 101.4, 109.2, 114.2, 119.2]) ctx.fillRect(x, 121.2, 2.2, 5.8);
  ctx.fillStyle = cream;
  ctx.fillRect(91.5, 140, 3.2, 12);
  ctx.fillRect(128.3, 140, 3.2, 12);
  ctx.restore();
}

function motifLamp(ctx, chap) {
  ctx.save();
  const face = chap.face;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Crescent and snow in the sky.
  ctx.fillStyle = STAMP_CREAM;
  ctx.beginPath();
  ctx.arc(49, 70, 7.5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.arc(52, 67.5, 7, 0, TAU);
  ctx.fill();
  const flakes = [
    [36, 86, 1, 0.8],
    [63, 62, 0.8, 0.7],
    [72, 78, 1.2, 0.85],
    [99, 62, 0.9, 0.7],
    [118, 74, 1.1, 0.8],
    [132, 92, 0.8, 0.65],
    [29, 108, 0.9, 0.7],
    [139, 112, 0.8, 0.6],
    [42, 98, 0.7, 0.6],
    [105, 75, 0.7, 0.65],
    [88, 68, 0.7, 0.6],
    [126, 105, 0.7, 0.55]
  ];
  ctx.fillStyle = STAMP_CREAM;
  for (const [fx, fy, fr, fa] of flakes) {
    ctx.globalAlpha = fa;
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Snow on the ground.
  ctx.strokeStyle = STAMP_CREAM;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(27, 152);
  ctx.quadraticCurveTo(49, 146, 68, 150);
  ctx.quadraticCurveTo(86, 154, 105, 149);
  ctx.quadraticCurveTo(124, 146, 142, 151);
  ctx.stroke();

  // Walls and roof.
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(49, 124);
  ctx.lineTo(49, 149);
  ctx.moveTo(119, 124);
  ctx.lineTo(119, 149);
  ctx.stroke();
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(34, 120);
  ctx.lineTo(84, 91);
  ctx.lineTo(134, 120);
  ctx.stroke();
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(43, 124);
  ctx.lineTo(125, 124);
  ctx.stroke();

  // Thick snow along the eaves.
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(38, 116);
  ctx.lineTo(84, 87.5);
  ctx.lineTo(130, 116);
  ctx.stroke();
  ctx.fillStyle = STAMP_CREAM;
  for (const [bx, by] of [[59, 104.5], [84, 87], [109, 104.5]]) {
    ctx.beginPath();
    ctx.arc(bx, by, 2.2, 0, TAU);
    ctx.fill();
  }

  // A door in shadow.
  ctx.strokeStyle = STAMP_DIM;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(102.5, 133.5, 10.5, 15);

  // The one lit window.
  ctx.strokeStyle = STAMP_DIM;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(67, 131);
  ctx.lineTo(62.5, 130);
  ctx.moveTo(101, 131);
  ctx.lineTo(105.5, 130);
  ctx.moveTo(67, 143);
  ctx.lineTo(62.5, 144.5);
  ctx.moveTo(101, 143);
  ctx.lineTo(105.5, 144.5);
  ctx.stroke();
  ctx.fillStyle = STAMP_CREAM;
  ctx.fillRect(71, 128, 26, 17);
  ctx.fillStyle = face;
  ctx.fillRect(83.2, 128, 1.6, 17);
  ctx.fillRect(71, 135.8, 26, 1.5);
  ctx.restore();
}

const STAMP_MOTIFS = {
  field: motifField,
  lane: motifLane,
  sea: motifSea,
  room: motifRoom,
  lamp: motifLamp
};

function renderStamp(chap) {
  const canvas = document.createElement("canvas");
  canvas.width = STAMP_W * STAMP_SCALE;
  canvas.height = STAMP_H * STAMP_SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const sw = STAMP_W;
  const sh = STAMP_H;
  ctx.scale(STAMP_SCALE, STAMP_SCALE);

  // Perforated stamp paper.
  ctx.fillStyle = "#fbf6eb";
  roundedRectPath(ctx, 0.7, 0.7, sw - 1.4, sh - 1.4, 3.4);
  ctx.fill();
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#000";
  ctx.beginPath();
  const cols = 12;
  const rows = 15;
  const dx = sw / cols;
  const dy = sh / rows;
  for (let i = 0; i < cols; i++) {
    const x = dx * (i + 0.5);
    addCircle(ctx, x, 0, 3.9);
    addCircle(ctx, x, sh, 3.9);
  }
  for (let i = 0; i < rows; i++) {
    const y = dy * (i + 0.5);
    addCircle(ctx, 0, y, 3.9);
    addCircle(ctx, sw, y, 3.9);
  }
  ctx.fill();
  ctx.restore();

  // Engraved colour field.
  const fx = 14;
  const fy = 14;
  const fw = sw - 28;
  const fh = sh - 28;
  ctx.fillStyle = chap.face;
  roundedRectPath(ctx, fx, fy, fw, fh, 2.4);
  ctx.fill();
  const depth = ctx.createLinearGradient(0, fy, 0, fy + fh);
  depth.addColorStop(0, "rgba(255,250,236,0.07)");
  depth.addColorStop(0.5, "rgba(0,0,0,0)");
  depth.addColorStop(1, "rgba(0,0,0,0.15)");
  ctx.fillStyle = depth;
  roundedRectPath(ctx, fx, fy, fw, fh, 2.4);
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = "rgba(250,244,230,0.58)";
  ctx.lineWidth = 1;
  roundedRectPath(ctx, fx + 5, fy + 5, fw - 10, fh - 10, 1.5);
  ctx.stroke();

  // Microtext and quiet rules.
  ctx.fillStyle = STAMP_CREAM;
  ctx.strokeStyle = STAMP_CREAM;
  ctx.textBaseline = "alphabetic";
  ctx.font = "600 6.3px " + FONT_LATIN;
  const topText = "THE POSSIBLE READER";
  const topTrack = fitTracking(ctx, topText, 1.15, 108);
  const topW = drawTracked(ctx, topText, sw / 2, 33.2, topTrack, "center", "rgba(250,244,230,0.9)");
  ctx.lineWidth = 0.9;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(sw / 2 - topW / 2 - 9, 30.9);
  ctx.lineTo(sw / 2 - topW / 2 - 3.5, 30.9);
  ctx.moveTo(sw / 2 + topW / 2 + 3.5, 30.9);
  ctx.lineTo(sw / 2 + topW / 2 + 9, 30.9);
  ctx.stroke();

  ctx.font = "600 7.2px " + FONT_LATIN;
  const bottomText = chap.num + " · " + chap.en;
  const bottomW = drawTracked(ctx, bottomText, sw / 2, 186.9, 1.5, "center", "rgba(250,244,230,0.92)");
  ctx.fillStyle = "rgba(250,244,230,0.72)";
  ctx.beginPath();
  ctx.arc(sw / 2 - bottomW / 2 - 7, 184.4, 0.95, 0, TAU);
  ctx.arc(sw / 2 + bottomW / 2 + 7, 184.4, 0.95, 0, TAU);
  ctx.fill();

  const motif = STAMP_MOTIFS[chap.key] || motifField;
  ctx.save();
  motif(ctx, chap);
  ctx.restore();

  // Fine engraved tooth.
  ctx.save();
  roundedRectPath(ctx, fx, fy, fw, fh, 2.4);
  ctx.clip();
  const rng = rngFrom(0x9b31c7a1);
  for (let i = 0; i < 260; i++) {
    const x = fx + rng() * fw;
    const y = fy + rng() * fh;
    ctx.fillStyle = rng() > 0.5 ? "rgba(255,250,238,0.06)" : "rgba(0,0,0,0.08)";
    ctx.fillRect(x, y, 0.55, 0.55);
  }
  ctx.restore();
  ctx.restore();
  return canvas;
}

function drawStamp(ctx, stamp, cx, cy) {
  if (!stamp) return;
  const w = STAMP_W * STAMP_ZOOM;
  const h = STAMP_H * STAMP_ZOOM;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(STAMP_ROT);
  ctx.shadowColor = "rgba(44,33,20,0.3)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 6;
  ctx.shadowOffsetX = 1;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(stamp, -w / 2, -h / 2, w, h);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Postmark

function drawPostmarkCenter(ctx, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // A small open book.
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.moveTo(0, -31.5);
  ctx.quadraticCurveTo(-6, -35.5, -12, -32.5);
  ctx.lineTo(-12, -24.5);
  ctx.quadraticCurveTo(-6, -27.5, 0, -23.5);
  ctx.quadraticCurveTo(6, -27.5, 12, -24.5);
  ctx.lineTo(12, -32.5);
  ctx.quadraticCurveTo(6, -35.5, 0, -31.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -31.5);
  ctx.lineTo(0, -23.5);
  ctx.stroke();
  // The last chapter.
  ctx.font = "400 24px " + FONT_SERIF;
  ctx.textBaseline = "alphabetic";
  drawTracked(ctx, "终章", 0, 10.5, 3.5, "center", color);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-11, 27.5);
  ctx.lineTo(-3.2, 27.5);
  ctx.moveTo(3.2, 27.5);
  ctx.lineTo(11, 27.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 27.5, 1.5, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function renderPostmark(dateStr, layout) {
  const S = 2;
  const box = layout.postmarkBox;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(box.w * S);
  canvas.height = Math.ceil(box.h * S);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(S, S);
  ctx.translate(-box.x, -box.y);

  const { cx, cy, r, turn } = box;
  const color = STAMP_INK;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Wavy cancellation reaching across the stamp.
  const waveStart = cx + r + 3;
  const waveEnd = box.x + box.w - 8;
  const waveGap = 14.2;
  const amplitude = 3.3;
  const waveLength = 46;
  ctx.lineWidth = 3.1;
  for (let line = 0; line < 4; line++) {
    const baseY = cy + waveGap * (line - 1.5);
    ctx.beginPath();
    for (let x = waveStart; x <= waveEnd; x += 2) {
      const local = x - waveStart;
      const fade = Math.min(1, local / 16);
      const y = baseY - local * 0.008 + Math.sin((local / waveLength) * TAU - 0.5) * amplitude * fade;
      if (x === waveStart) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(turn);
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  ctx.arc(0, 0, r - 14, 0, TAU);
  ctx.stroke();

  const band = r - 7.2;
  arcText(ctx, dateStr, band, -Math.PI / 2, 1.62, "600 13.4px " + FONT_LATIN, color, 2.2);
  arcText(ctx, "THE POSSIBLE READER", band, Math.PI / 2, 2.55, "600 10.1px " + FONT_LATIN, color, 1.9);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(-band, 0, 1.6, 0, TAU);
  ctx.arc(band, 0, 1.6, 0, TAU);
  ctx.fill();

  drawPostmarkCenter(ctx, color);
  ctx.restore();

  // Rubber-stamp voids.
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#000";
  const rng = rngFrom(0x3a7c41d9);
  for (let i = 0; i < 280; i++) {
    const x = box.x + rng() * box.w;
    const y = box.y + rng() * box.h;
    const rr = 0.35 + rng() * rng() * 1.15;
    ctx.globalAlpha = 0.2 + rng() * 0.42;
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  return { canvas, x: box.x, y: box.y, w: box.w, h: box.h };
}

// ---------------------------------------------------------------------------
// Caption and letter

function paintCaption(ctx, layout, chap, dateStr) {
  const base = layout.capBase;
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = INK;

  // Date on the right.
  ctx.font = "400 24px " + FONT_LATIN;
  const dateW = trackedWidth(ctx, dateStr, 2.1);
  drawTracked(ctx, dateStr, RIGHT, base - 1.5, 2.1, "right", SOFT_INK);

  // Small caps line: number, rule, FIELD · THE POSSIBLE READER.
  ctx.font = "500 15px " + FONT_LATIN;
  const metaText = chap.en + "  ·  THE POSSIBLE READER";
  const metaW = trackedWidth(ctx, metaText, 2.5);
  ctx.font = "500 16px " + FONT_LATIN;
  const numW = trackedWidth(ctx, chap.num, 2.2);
  const prefixW = numW + 16 + 18 + 16;
  const gapAfterTitle = 28;

  // Chapter title, shrinking only if a title were unusually long.
  const availableTitle = RIGHT - LEFT - dateW - 44 - prefixW - metaW - gapAfterTitle;
  let titleSize = 42;
  let titleTrack = 5;
  ctx.font = "400 " + titleSize + "px " + FONT_SERIF;
  let titleW = trackedWidth(ctx, chap.title, titleTrack);
  while (titleW > availableTitle && titleSize > 24) {
    titleSize -= 2;
    titleTrack = Math.max(2, titleTrack - 0.25);
    ctx.font = "400 " + titleSize + "px " + FONT_SERIF;
    titleW = trackedWidth(ctx, chap.title, titleTrack);
  }
  drawTracked(ctx, chap.title, LEFT, base, titleTrack, "left", INK);

  let cursor = LEFT + titleW + gapAfterTitle;
  ctx.font = "500 16px " + FONT_LATIN;
  drawTracked(ctx, chap.num, cursor, base - 3, 2.2, "left", CINNABAR);
  cursor += numW + 16;
  ctx.strokeStyle = "rgba(75,61,45,0.42)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cursor, base - 8.5);
  ctx.lineTo(cursor + 18, base - 8.5);
  ctx.stroke();
  cursor += 18 + 16;
  ctx.font = "500 15px " + FONT_LATIN;
  drawTracked(ctx, metaText, cursor, base - 2, 2.5, "left", SOFT_INK);

  // The single rule that opens the letter paper.
  ctx.strokeStyle = "rgba(78,62,45,0.24)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(LEFT, layout.ruleY + 0.5);
  ctx.lineTo(RIGHT, layout.ruleY + 0.5);
  ctx.stroke();
  ctx.restore();
}

function paintLetter(ctx, layout, lines) {
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Salutation: the one line the house writes for you.
  setLetterSpacing(ctx, "0px");
  ctx.font = "400 " + SAL_SIZE + "px " + FONT_KAI;
  ctx.fillStyle = CINNABAR;
  drawTracked(ctx, "致你。", LETTER_X, layout.salBase, SAL_TRACK, "left", CINNABAR);

  // The visitor's words. Whole lines are drawn in one call so emoji,
  // combining marks and Latin words keep their natural shaping.
  if (lines.length) {
    ctx.font = "400 " + BODY_SIZE + "px " + FONT_KAI;
    setLetterSpacing(ctx, BODY_TRACK + "px");
    ctx.fillStyle = INK;
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].text) continue;
      ctx.fillText(lines[i].text, LETTER_X, layout.bodyTop + BODY_BASELINE + i * BODY_LINE);
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Layout, composition and export

function buildLayout(lines) {
  const mountX = SIDE;
  const mountY = TOP;
  const mountW = MOUNT_W;
  const mountH = MOUNT_H;
  const photoX = mountX + MAT;
  const photoY = mountY + MAT;
  const mountBottom = mountY + mountH;
  const capBase = mountBottom + 74;
  const ruleY = mountBottom + 118;
  const letterTop = ruleY;
  const salBase = letterTop + SAL_OFFSET;
  const bodyTop = letterTop + BODY_OFFSET;
  const salEnd = salBase + 34;
  const bodyEnd = lines.length ? bodyTop + lines.length * BODY_LINE : salEnd;

  const stampCenterY = letterTop + STAMP_CY_OFFSET;
  const halfW = (STAMP_W * STAMP_ZOOM) / 2;
  const halfH = (STAMP_H * STAMP_ZOOM) / 2;
  const stampExtent =
    halfW * Math.abs(Math.sin(STAMP_ROT)) + halfH * Math.abs(Math.cos(STAMP_ROT));
  const stampBottom = stampCenterY + stampExtent + 18;

  const pmCy = letterTop + POSTMARK.cyOffset;
  const pmBox = {
    cx: POSTMARK.cx,
    cy: pmCy,
    r: POSTMARK.r,
    turn: POSTMARK.turn,
    x: POSTMARK.cx - POSTMARK.r - 14,
    y: pmCy - POSTMARK.r - 16,
    w: 0,
    h: 0
  };
  pmBox.w = RIGHT + 4 - pmBox.x;
  pmBox.h = POSTMARK.r * 2 + 32;

  const height = Math.ceil(Math.max(bodyEnd, stampBottom) + BOTTOM_PAD);
  return {
    width: W,
    height,
    mountX,
    mountY,
    mountW,
    mountH,
    photoX,
    photoY,
    photoW: PHOTO_W,
    photoH: PHOTO_H,
    capBase,
    ruleY,
    letterTop,
    salBase,
    bodyTop,
    stampCenterY,
    postmarkBox: pmBox
  };
}

function compose(snapshot, chap, dateStr, lines, stationery) {
  const layout = buildLayout(lines);
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d", { alpha: false }) || canvas.getContext("2d");
  if (!ctx) throw new Error("Unable to create a 2D canvas for the postcard.");

  paintPaper(ctx, layout.height, stationery);
  paintPhoto(ctx, snapshot, layout);
  paintCaption(ctx, layout, chap, dateStr);
  paintLetter(ctx, layout, lines);

  const stamp = renderStamp(chap);
  drawStamp(ctx, stamp, STAMP_CX, layout.stampCenterY);

  const postmark = renderPostmark(dateStr, layout);
  if (postmark) {
    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.globalCompositeOperation = "multiply";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(postmark.canvas, postmark.x, postmark.y, postmark.w, postmark.h);
    ctx.restore();
  }

  return canvas;
}

function captureSource(source) {
  if (
    !source ||
    typeof source !== "object" ||
    typeof source.getContext !== "function" ||
    !(source.width > 0) ||
    !(source.height > 0)
  ) {
    throw new TypeError("printCard expects a painted HTMLCanvasElement as source.");
  }
  const width = Math.round(source.width);
  const height = Math.round(source.height);
  const snapshot = document.createElement("canvas");
  snapshot.width = width;
  snapshot.height = height;
  const ctx = snapshot.getContext("2d");
  if (!ctx) throw new Error("Unable to create a 2D canvas for the source image.");
  ctx.drawImage(source, 0, 0, width, height);
  return snapshot;
}

function canvasToPng(canvas) {
  return new Promise((resolve, reject) => {
    const fail = err =>
      reject(err instanceof Error ? err : new Error("Unable to export the postcard as PNG."));
    const viaDataUrl = () => {
      try {
        const url = canvas.toDataURL("image/png");
        const comma = url.indexOf(",");
        if (comma < 0) throw new Error("The browser returned no PNG data.");
        const binary = atob(url.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        resolve(new Blob([bytes], { type: "image/png" }));
      } catch (err) {
        fail(err);
      }
    };
    if (typeof canvas.toBlob !== "function") {
      viaDataUrl();
      return;
    }
    let called = false;
    try {
      canvas.toBlob(blob => {
        if (called) return;
        called = true;
        if (blob) resolve(blob);
        else viaDataUrl();
      }, "image/png");
    } catch (err) {
      called = true;
      fail(err);
    }
  });
}

export async function printCard({ source, id, title, text, date = new Date() } = {}) {
  // Copy the rendered frame synchronously, before any await touches the page.
  const snapshot = captureSource(source);
  const visitorText = normalizeVisitorText(text);
  const chap = resolveChapter(id, title);
  const dateStr = formatDate(date);

  const [stationery] = await Promise.all([
    withTimeout(loadStationery().catch(() => null), null, 2800),
    withTimeout(ensureFonts(visitorText + chap.title + "终章"), null, 2200)
  ]);

  // Measure with the exact body style used for drawing.
  const meter = document.createElement("canvas").getContext("2d");
  if (!meter) throw new Error("Unable to measure the postcard text.");
  meter.font = "400 " + BODY_SIZE + "px " + FONT_KAI;
  setLetterSpacing(meter, BODY_TRACK + "px");
  const measure = s => meter.measureText(s).width;
  const lines = wrapVisitorText(visitorText, LETTER_W, measure);

  const canvas = compose(snapshot, chap, dateStr, lines, stationery);
  return canvasToPng(canvas);
}
