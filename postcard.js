/*
 * Rainforest postcard compositor for haoshu.dev.
 * A lazy, dependency-free Canvas 2D renderer. Nothing loads until a visitor
 * actually keeps a postcard.
 */
(() => {
  "use strict";

  const SCRIPT_DIR = (() => {
    try {
      const script = document.currentScript;
      return new URL(".", script && script.src ? script.src : document.baseURI).href;
    } catch {
      return "";
    }
  })();

  const TAU = Math.PI * 2;
  const W = 1600;
  const SIDE = 58;
  const TOP = 48;
  const MAT = 12;
  const FOOT = 286;

  const INK = "#173d33";
  const RED = "#b54d2e";
  const SOFT = "#52695c";
  const IVORY = "#f6f0e1";
  const PRINT_PAPER = "#fffcf3";

  const FONT_WEN = 'WenKai, "Kaiti SC", STKaiti, KaiTi, "Kaiti TC", serif';
  const FONT_LATIN = 'Newsreader, Georgia, "Times New Roman", serif';
  const FONT_DATE = 'Georgia, "Times New Roman", "Songti SC", serif';

  const SCENES = {
    "雨林晨雾": { index: "01", motif: "mist", face: "#173f35" },
    "蓝蝶听雨": { index: "02", motif: "butterfly", face: "#163c38" },
    "夜河流萤": { index: "03", motif: "firefly", face: "#103238" }
  };

  const STAMP_W = 168;
  const STAMP_H = 210;
  const STAMP_SCALE = 3;
  const STAMP_ZOOM = 1.075;

  const POSTMARK = { x: 1271, y: 143, radius: 71, turn: -0.09 };

  const imageCache = Object.create(null);
  let fontPromise = null;
  let grainTile = null;

  function assetUrl(name) {
    try {
      return new URL("assets/" + name, SCRIPT_DIR || document.baseURI).href;
    } catch {
      return "assets/" + name;
    }
  }

  function loadImage(name) {
    if (!imageCache[name]) {
      const pending = new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Unable to load " + name));
        img.src = assetUrl(name);
      });
      pending.catch(() => { delete imageCache[name]; });
      imageCache[name] = pending;
    }
    return imageCache[name];
  }

  function withFallback(promise, fallback, ms) {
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

  function loadFonts() {
    if (!fontPromise) {
      let pending;
      try {
        if (document.fonts && typeof document.fonts.load === "function") {
          const quiet = p => Promise.resolve(p).catch(() => []);
          pending = Promise.all([
            quiet(document.fonts.load('400 82px WenKai', "雨林晨雾蓝蝶听雨夜河流萤")),
            quiet(document.fonts.load('600 26px Newsreader', "haoshu.dev RAINFOREST POST 0123456789")),
            quiet(document.fonts.load('500 26px Newsreader', "haoshu.dev 2026.12.19")),
            quiet(document.fonts.load('600 14px Newsreader', "2026.12.19 RAINFOREST POST haoshu.dev 01 02 03"))
          ]);
        } else {
          pending = Promise.resolve();
        }
      } catch {
        pending = Promise.resolve();
      }
      fontPromise = pending;
    }
    return fontPromise;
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

  function localDateText(date) {
    let when = null;
    if (date instanceof Date) when = new Date(date.getTime());
    else if (date !== undefined && date !== null) when = new Date(date);
    if (!when || !isFinite(when.getTime())) when = new Date();
    return String(when.getFullYear()).padStart(4, "0") + "." + pad2(when.getMonth() + 1) + "." + pad2(when.getDate());
  }

  function resolveScene(input) {
    const title = typeof input === "string" ? input.replace(/\s+/g, " ").trim() : "";
    if (SCENES[title]) {
      const known = SCENES[title];
      return { title, index: known.index, motif: known.motif, face: known.face };
    }
    const fallbackTitle = Array.from(title || "雨林").slice(0, 8).join("");
    return { title: fallbackTitle, index: "", motif: "mist", face: "#173f35" };
  }

  // Keep the visitor's pixels before anything asynchronous can touch the source canvas.
  function captureSource(source) {
    if (!source || typeof source !== "object" || typeof source.getContext !== "function" || !(source.width > 0) || !(source.height > 0)) {
      throw new TypeError("makeRainPostcard expects a painted HTMLCanvasElement as its first argument.");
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

  async function makeRainPostcard(source, sceneTitle, date = new Date()) {
    const snapshot = captureSource(source);
    const scene = resolveScene(sceneTitle);
    const dateText = localDateText(date);

    const [paper, fern] = await Promise.all([
      withFallback(loadImage("stationery.webp"), null, 3500),
      withFallback(loadImage("pressed-fern.webp"), null, 3500),
      withFallback(loadFonts(), null, 3000)
    ]);

    const canvas = compose(snapshot, scene, dateText, paper, fern);
    return canvasToPng(canvas);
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
        data.data[i] = 84;
        data.data[i + 1] = 64;
        data.data[i + 2] = 38;
        data.data[i + 3] = Math.floor(rng() * 19);
      } else if (r > 0.5) {
        data.data[i] = 255;
        data.data[i + 1] = 252;
        data.data[i + 2] = 240;
        data.data[i + 3] = Math.floor(rng() * 22);
      }
    }
    ctx.putImageData(data, 0, 0);
    grainTile = tile;
    return grainTile;
  }

  function paintPaper(ctx, height, paper) {
    const base = ctx.createLinearGradient(0, 0, W, height);
    base.addColorStop(0, "#fdfaf2");
    base.addColorStop(0.52, "#fbf7ed");
    base.addColorStop(1, "#f8f3e7");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, height);

    if (paper && paper.naturalWidth) {
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      ctx.globalAlpha = 0.64;
      const tile = 288;
      let row = 0;
      for (let y = -14; y < height; y += tile, row++) {
        for (let x = -18 + (row % 2 ? 23 : 0); x < W; x += tile) {
          ctx.drawImage(paper, x, y, tile, tile);
        }
      }
      ctx.restore();
    }

    // Quiet mottling: the page should feel like paper, never like a flat swatch.
    const rng = rngFrom(0x2f6e9a11);
    ctx.save();
    for (let i = 0; i < 9; i++) {
      const x = rng() * W;
      const y = rng() * height;
      const r = 170 + rng() * 310;
      const light = i % 2 === 0;
      const wash = ctx.createRadialGradient(x, y, 0, x, y, r);
      wash.addColorStop(0, light ? "rgba(255,252,242,0.16)" : "rgba(132,104,62,0.045)");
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
    for (let i = 0; i < 240; i++) {
      const x = fibre() * W;
      const y = fibre() * height;
      const len = 8 + fibre() * fibre() * 56;
      const angle = fibre() * TAU;
      const bend = (fibre() - 0.5) * len * 0.66;
      const pale = fibre() > 0.45;
      ctx.strokeStyle = pale
        ? "rgba(255,253,245," + (0.07 + fibre() * 0.1).toFixed(3) + ")"
        : "rgba(98,75,43," + (0.028 + fibre() * 0.05).toFixed(3) + ")";
      ctx.lineWidth = 0.55 + fibre() * 0.95;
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

    // A little age at the edges, as if the card had been kept in a book.
    const topEdge = ctx.createLinearGradient(0, 0, 0, 36);
    topEdge.addColorStop(0, "rgba(104,80,46,0.06)");
    topEdge.addColorStop(1, "rgba(104,80,46,0)");
    ctx.fillStyle = topEdge;
    ctx.fillRect(0, 0, W, 36);

    const bottomEdge = ctx.createLinearGradient(0, height - 42, 0, height);
    bottomEdge.addColorStop(0, "rgba(92,70,38,0)");
    bottomEdge.addColorStop(1, "rgba(92,70,38,0.07)");
    ctx.fillStyle = bottomEdge;
    ctx.fillRect(0, height - 42, W, 42);

    const leftEdge = ctx.createLinearGradient(0, 0, 30, 0);
    leftEdge.addColorStop(0, "rgba(100,78,44,0.05)");
    leftEdge.addColorStop(1, "rgba(100,78,44,0)");
    ctx.fillStyle = leftEdge;
    ctx.fillRect(0, 0, 30, height);

    const rightEdge = ctx.createLinearGradient(W - 30, 0, W, 0);
    rightEdge.addColorStop(0, "rgba(100,78,44,0)");
    rightEdge.addColorStop(1, "rgba(100,78,44,0.05)");
    ctx.fillStyle = rightEdge;
    ctx.fillRect(W - 30, 0, 30, height);
  }

  function paintMount(ctx, layout, snapshot) {
    const { mountX, mountY, mountW, mountH, photoX, photoY, photoW, photoH } = layout;

    ctx.save();
    ctx.fillStyle = PRINT_PAPER;
    ctx.shadowColor = "rgba(50,38,20,0.25)";
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 14;
    ctx.fillRect(mountX, mountY, mountW, mountH);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = PRINT_PAPER;
    ctx.shadowColor = "rgba(50,38,20,0.15)";
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 2;
    ctx.fillRect(mountX, mountY, mountW, mountH);
    ctx.restore();

    const shade = ctx.createLinearGradient(0, mountY, 0, mountY + mountH);
    shade.addColorStop(0, "#fffdf8");
    shade.addColorStop(1, "#fbf7ed");
    ctx.fillStyle = shade;
    ctx.fillRect(mountX, mountY, mountW, mountH);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(snapshot, photoX, photoY, photoW, photoH);
    ctx.restore();

    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(28,44,35,0.22)";
    ctx.strokeRect(photoX + 0.5, photoY + 0.5, photoW - 1, photoH - 1);
    ctx.strokeStyle = "rgba(86,66,36,0.17)";
    ctx.strokeRect(mountX + 0.5, mountY + 0.5, mountW - 1, mountH - 1);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Shared vector helpers

  function roundedRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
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

  function measureTracked(ctx, text, tracking, font) {
    ctx.save();
    if (font) ctx.font = font;
    const chars = Array.from(text);
    let width = 0;
    for (let i = 0; i < chars.length; i++) {
      width += ctx.measureText(chars[i]).width;
      if (i < chars.length - 1) width += tracking;
    }
    ctx.restore();
    return width;
  }

  function fillTracked(ctx, text, x, y, tracking, font, color, align = "left") {
    ctx.save();
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    const chars = Array.from(text);
    const widths = [];
    let total = 0;
    for (const ch of chars) {
      const w = ctx.measureText(ch).width;
      widths.push(w);
      total += w;
    }
    total += tracking * Math.max(0, chars.length - 1);
    let cursor = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], cursor, y);
      cursor += widths[i] + tracking;
    }
    ctx.restore();
    return total;
  }

  // ---------------------------------------------------------------------------
  // Stamp

  function fernFrond(ctx) {
    const p0 = [-36, 58];
    const p1 = [-42, 18];
    const p2 = [-14, -24];
    const p3 = [26, -50];
    const point = t => {
      const m = 1 - t;
      const a = m * m * m;
      const b = 3 * m * m * t;
      const c = 3 * m * t * t;
      const d = t * t * t;
      return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
    };
    const tangent = t => {
      const m = 1 - t;
      const x = 3 * m * m * (p1[0] - p0[0]) + 6 * m * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
      const y = 3 * m * m * (p1[1] - p0[1]) + 6 * m * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
      const len = Math.hypot(x, y) || 1;
      return [x / len, y / len];
    };

    ctx.save();
    ctx.fillStyle = IVORY;
    ctx.strokeStyle = IVORY;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const pairs = 15;
    for (let i = 0; i < pairs; i++) {
      const u = i / (pairs - 1);
      const t = 0.1 + u * 0.8;
      const [tx, ty] = tangent(t);
      const along = Math.atan2(ty, tx);
      const profile = Math.pow(Math.sin(Math.PI * (0.07 + u * 0.9)), 0.82) * (1 - 0.18 * u);
      const length = 2.2 + 30.5 * profile;
      const bulge = 1.9 + length * 0.108;
      const tilt = 0.58 - 0.22 * u;
      for (const side of [1, -1]) {
        const tt = t + (side < 0 ? 0.013 : 0);
        const [bx, by] = point(tt);
        const [nx, ny] = tangent(tt);
        const dir = along + side * (Math.PI / 2 - tilt);
        const dx = Math.cos(dir);
        const dy = Math.sin(dir);
        const len = length * (side < 0 ? 0.94 : 1);
        const sweep = len * 0.2;
        const ex = bx + dx * len + nx * sweep;
        const ey = by + dy * len + ny * sweep;
        const qx = -dy;
        const qy = dx;
        const midX = bx + dx * len * 0.46 + nx * len * 0.09;
        const midY = by + dy * len * 0.46 + ny * len * 0.09;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(midX + qx * bulge, midY + qy * bulge, ex, ey);
        ctx.quadraticCurveTo(midX - qx * bulge * 0.82, midY - qy * bulge * 0.82, bx, by);
        ctx.fill();
      }
    }

    ctx.lineWidth = 2.25;
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.bezierCurveTo(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
    ctx.stroke();
    ctx.restore();
  }

  function drawMistMotif(ctx) {
    // A cinnabar dawn behind a fern, with thin ribbons of mist.
    ctx.save();
    ctx.strokeStyle = IVORY;
    ctx.lineCap = "round";
    ctx.lineWidth = 1.25;
    ctx.globalAlpha = 0.52;
    ctx.beginPath();
    ctx.moveTo(-52, -5);
    ctx.bezierCurveTo(-37, -10, -20, -4, -4, -7);
    ctx.bezierCurveTo(5, -9, 12, -7, 18, -5);
    ctx.stroke();
    ctx.globalAlpha = 0.43;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-48, 15);
    ctx.bezierCurveTo(-34, 10, -21, 18, -8, 16);
    ctx.bezierCurveTo(1, 14, 8, 16, 14, 18);
    ctx.stroke();
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-31, 28);
    ctx.bezierCurveTo(-23, 25, -14, 29, -7, 27);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = "#c45937";
    ctx.beginPath();
    ctx.arc(29, -27, 17.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(246,240,225,0.58)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(29, -27, 21.6, 0, TAU);
    ctx.stroke();
    ctx.restore();

    fernFrond(ctx);
  }

  function upperWingPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(2.2, -9);
    ctx.bezierCurveTo(8, -22, 19, -36, 33, -42.5);
    ctx.bezierCurveTo(40, -45.8, 47, -44.5, 49.5, -39);
    ctx.bezierCurveTo(51.5, -33.5, 50.5, -26.5, 47.5, -20.5);
    ctx.bezierCurveTo(45.5, -16, 42.5, -11.8, 39, -8.8);
    ctx.quadraticCurveTo(36.4, -4.4, 32.8, -5.3);
    ctx.quadraticCurveTo(29.8, -1.7, 26.2, -2.8);
    ctx.quadraticCurveTo(23, -0.1, 19.6, -1.3);
    ctx.quadraticCurveTo(16.2, 1.6, 13, -2.3);
    ctx.bezierCurveTo(8.6, -3.8, 5.2, -6.3, 2.2, -9);
    ctx.closePath();
  }

  function lowerWingPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(2, 0.6);
    ctx.bezierCurveTo(11, -1.2, 22, 1.2, 30, 7.5);
    ctx.bezierCurveTo(36, 12.5, 40, 19.5, 39.8, 25.5);
    ctx.bezierCurveTo(39.6, 30, 37, 34, 33.5, 35.5);
    ctx.quadraticCurveTo(28, 39.2, 24, 36.2);
    ctx.quadraticCurveTo(18.5, 38.5, 15.4, 34.2);
    ctx.bezierCurveTo(9.5, 30, 5.2, 22, 3, 14);
    ctx.bezierCurveTo(2.1, 10, 1.7, 5, 2, 0.6);
    ctx.closePath();
  }

  function butterflyWings(ctx) {
    // Upper wing
    ctx.save();
    const upper = ctx.createLinearGradient(2, -10, 48, -36);
    upper.addColorStop(0, "#2f8590");
    upper.addColorStop(0.58, "#2d8792");
    upper.addColorStop(1, "#1f5f6d");
    ctx.fillStyle = upper;
    upperWingPath(ctx);
    ctx.fill();

    ctx.save();
    upperWingPath(ctx);
    ctx.clip();
    ctx.strokeStyle = "rgba(246,240,225,0.68)";
    ctx.lineWidth = 1.08;
    ctx.lineCap = "round";
    const veins = [
      "M4,-7.5C12,-20 25,-34 41,-41",
      "M4,-6.5C16,-12 31,-21 47,-27",
      "M4,-5.5C15,-6 27,-9 38,-11.5",
      "M4,-5.5C10,-2.5 16,-1.5 22,-2.5"
    ];
    for (const d of veins) {
      ctx.stroke(new Path2D(d));
    }
    ctx.fillStyle = "#c95a39";
    const dots = [[46.2, -38.2, 1.15], [47.4, -31.2, 1.25], [45.3, -24.2, 1.25], [41.4, -16.7, 1.2], [37.5, -10.8, 1.15], [32.2, -6.4, 1.15], [25.2, -3.6, 1.1], [17.4, -2.4, 1.05]];
    for (const [x, y, r] of dots) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    upperWingPath(ctx);
    ctx.strokeStyle = IVORY;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.restore();

    // Lower wing
    ctx.save();
    const lower = ctx.createLinearGradient(3, 2, 38, 32);
    lower.addColorStop(0, "#297784");
    lower.addColorStop(1, "#184b58");
    ctx.fillStyle = lower;
    lowerWingPath(ctx);
    ctx.fill();

    ctx.save();
    lowerWingPath(ctx);
    ctx.clip();
    ctx.strokeStyle = "rgba(246,240,225,0.62)";
    ctx.lineWidth = 1.05;
    ctx.lineCap = "round";
    const lowVeins = [
      "M4,2.5C14,5 25,10 35,17",
      "M4,4.5C12,11 22,20 34,29",
      "M4,6.5C9,15 15,25 22,34",
      "M4,8C6,16 8,24 11,32"
    ];
    for (const d of lowVeins) ctx.stroke(new Path2D(d));
    ctx.fillStyle = "#c95a39";
    const lowDots = [[34.8, 12.2, 1.1], [38.3, 19.5, 1.2], [38.6, 26.8, 1.2], [35.2, 32.8, 1.15], [28.2, 36.5, 1.15], [20.6, 35.7, 1.1], [13.8, 31.3, 1.05]];
    for (const [x, y, r] of lowDots) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    lowerWingPath(ctx);
    ctx.strokeStyle = IVORY;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.restore();
  }

  function drawButterflyMotif(ctx) {
    // Fine rain behind the wings.
    ctx.save();
    ctx.strokeStyle = "rgba(246,240,225,0.34)";
    ctx.lineWidth = 1.15;
    ctx.lineCap = "round";
    const rain = [[-52, -44, -47, -30], [-41, -48, -37, -36], [-33, -34, -29, -23], [49, -46, 45, -35], [52, -29, 49, -19], [-52, 1, -48, 12]];
    for (const [x1, y1, x2, y2] of rain) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();

    // One broad wet leaf, drawn as a quiet plinth for the butterfly.
    ctx.save();
    const leaf = new Path2D("M-49,50C-28,30 -4,17 22,17C35,17 44,20 49,24C41,31 30,39 15,45C-7,53 -31,55 -49,50Z");
    ctx.fillStyle = "#1c4b3f";
    ctx.fill(leaf);
    ctx.save();
    ctx.clip(leaf);
    ctx.strokeStyle = "rgba(246,240,225,0.55)";
    ctx.lineWidth = 1.1;
    ctx.lineCap = "round";
    ctx.stroke(new Path2D("M-49,50C-26,38 8,26 47,24"));
    for (const d of [
      "M-35,45C-31,37 -24,30 -14,26",
      "M-17,40C-11,31 -2,25 9,22",
      "M3,34C8,28 15,24 22,22",
      "M-24,46C-18,46 -8,46 2,44",
      "M0,40C8,40 18,39 27,36"
    ]) ctx.stroke(new Path2D(d));
    ctx.restore();
    ctx.strokeStyle = IVORY;
    ctx.lineWidth = 1.65;
    ctx.lineJoin = "round";
    ctx.stroke(leaf);
    ctx.lineWidth = 1.8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-49, 50);
    ctx.quadraticCurveTo(-55, 54, -58, 56.5);
    ctx.stroke();
    ctx.restore();

    // A tiny drop on the leaf shoulder.
    ctx.save();
    ctx.fillStyle = IVORY;
    ctx.beginPath();
    ctx.moveTo(35.5, 27.5);
    ctx.bezierCurveTo(38.2, 31.2, 38.6, 34, 35.5, 34.4);
    ctx.bezierCurveTo(32.4, 34, 32.8, 31.2, 35.5, 27.5);
    ctx.fill();
    ctx.restore();

    // Butterfly, shown from above and tilted a touch off the vertical.
    ctx.save();
    ctx.translate(0, -14);
    ctx.rotate(-0.13);
    ctx.scale(0.95, 0.95);

    ctx.save();
    ctx.strokeStyle = IVORY;
    ctx.fillStyle = IVORY;
    ctx.lineWidth = 1.35;
    ctx.lineCap = "round";
    for (const side of [1, -1]) {
      ctx.beginPath();
      ctx.moveTo(side * 1.4, -17);
      ctx.bezierCurveTo(side * 3.5, -25, side * 8, -31, side * 13.5, -32.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(side * 13.8, -32.6, 1.45, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    for (const side of [1, -1]) {
      ctx.save();
      ctx.scale(side, 1);
      butterflyWings(ctx);
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = IVORY;
    ctx.beginPath();
    ctx.moveTo(-2.7, -6);
    ctx.bezierCurveTo(-3.5, 2, -2.8, 13, 0, 17);
    ctx.bezierCurveTo(2.8, 13, 3.5, 2, 2.7, -6);
    ctx.bezierCurveTo(1.5, -9, -1.5, -9, -2.7, -6);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -14.2, 3.15, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  function drawFireflyMotif(ctx, face) {
    // Crescent moon, cut from ivory against the night ink.
    ctx.save();
    ctx.fillStyle = IVORY;
    ctx.beginPath();
    ctx.arc(30, -31, 14.5, 0, TAU);
    ctx.fill();
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.arc(36, -35.2, 12.8, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Hanging vine in the upper left.
    ctx.save();
    ctx.strokeStyle = IVORY;
    ctx.fillStyle = IVORY;
    ctx.lineWidth = 1.45;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-51, -51);
    ctx.bezierCurveTo(-42, -43, -38, -29, -34, -11);
    ctx.stroke();
    const vineLeaves = [[-45.5, -44.8, -0.2, 1], [-40.2, -35.2, 2.5, 1], [-36.2, -23, -0.3, 1], [-34.2, -16.5, 2.4, 1]];
    for (const [x, y, rot, dir] of vineLeaves) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(dir * 4.1, 0, 4.6, 1.85, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Mist on the far bank.
    ctx.save();
    ctx.strokeStyle = "rgba(246,240,225,0.46)";
    ctx.lineWidth = 1.1;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-49, -15);
    ctx.quadraticCurveTo(-30, -18, -11, -14.5);
    ctx.moveTo(25, -14);
    ctx.quadraticCurveTo(37, -16.5, 50, -13);
    ctx.stroke();
    ctx.restore();

    // River: two banks, three glints, widening toward the viewer.
    ctx.save();
    ctx.strokeStyle = IVORY;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 1.95;
    ctx.beginPath();
    ctx.moveTo(4, -16);
    ctx.bezierCurveTo(-5, -2, -17, 24, -31, 56);
    ctx.moveTo(16, -16);
    ctx.bezierCurveTo(28, 3, 38, 28, 53, 54);
    ctx.stroke();

    ctx.strokeStyle = "rgba(246,240,225,0.68)";
    ctx.lineWidth = 1.22;
    ctx.beginPath();
    ctx.moveTo(8, -13.5);
    ctx.bezierCurveTo(1, 8, -10, 34, -16, 57);
    ctx.moveTo(10.5, -13.5);
    ctx.bezierCurveTo(10, 11, 4, 37, 2, 58);
    ctx.moveTo(12.5, -13.5);
    ctx.bezierCurveTo(18, 10, 22, 36, 26, 57);
    ctx.stroke();

    ctx.strokeStyle = "rgba(246,240,225,0.42)";
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.ellipse(-5, 35, 7.5, 2, -0.05, 0.1, Math.PI - 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(7, 46, 9.5, 2.4, 0.02, 0.12, Math.PI - 0.22);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(34, 42, 5.6, 1.6, 0.06, 0.15, Math.PI - 0.25);
    ctx.stroke();
    ctx.restore();

    // Reeds on the near bank.
    ctx.save();
    ctx.strokeStyle = IVORY;
    ctx.lineWidth = 1.75;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-49, 56);
    ctx.bezierCurveTo(-51, 41, -48, 27, -42, 15);
    ctx.moveTo(-45.5, 56);
    ctx.bezierCurveTo(-42, 43, -37, 34, -30, 26);
    ctx.stroke();
    ctx.fillStyle = IVORY;
    ctx.beginPath();
    ctx.ellipse(-42.1, 13.4, 1.55, 4.5, 0.28, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Fireflies.
    const flies = [
      [-24, 29, 2.45], [-7, 11, 1.85], [7, 24, 2.6], [27, 4, 2.0],
      [34, 37, 2.2], [-35, 46, 1.8], [15, 47, 1.7], [-18, -2, 1.45]
    ];
    ctx.save();
    for (const [x, y, r] of flies) {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 4.4);
      glow.addColorStop(0, "rgba(225,132,82,0.42)");
      glow.addColorStop(0.45, "rgba(225,132,82,0.17)");
      glow.addColorStop(1, "rgba(225,132,82,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, r * 4.4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#dd8253";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#f8e3c4";
      ctx.beginPath();
      ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.38, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function renderStamp(scene) {
    const canvas = document.createElement("canvas");
    canvas.width = STAMP_W * STAMP_SCALE;
    canvas.height = STAMP_H * STAMP_SCALE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const sw = STAMP_W;
    const sh = STAMP_H;
    ctx.scale(STAMP_SCALE, STAMP_SCALE);

    // Perforated stamp paper.
    ctx.fillStyle = "#fdfaf2";
    roundedRectPath(ctx, 0.8, 0.8, sw - 1.6, sh - 1.6, 3.2);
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
      addCircle(ctx, x, 0, 4.25);
      addCircle(ctx, x, sh, 4.25);
    }
    for (let i = 0; i < rows; i++) {
      const y = dy * (i + 0.5);
      addCircle(ctx, 0, y, 4.25);
      addCircle(ctx, sw, y, 4.25);
    }
    ctx.fill();
    ctx.restore();

    // Engraved colour field.
    const fx = 14;
    const fy = 14;
    const fw = sw - 28;
    const fh = sh - 28;
    ctx.fillStyle = scene.face;
    roundedRectPath(ctx, fx, fy, fw, fh, 2.2);
    ctx.fill();
    const depth = ctx.createLinearGradient(0, fy, 0, fy + fh);
    depth.addColorStop(0, "rgba(255,255,255,0.035)");
    depth.addColorStop(1, "rgba(0,0,0,0.13)");
    ctx.fillStyle = depth;
    roundedRectPath(ctx, fx, fy, fw, fh, 2.2);
    ctx.fill();

    ctx.strokeStyle = "rgba(246,240,225,0.78)";
    ctx.lineWidth = 1;
    roundedRectPath(ctx, fx + 5, fy + 5, fw - 10, fh - 10, 1.4);
    ctx.stroke();

    // Microtext, kept as small as real stamp engraving.
    const topLabel = scene.index ? "RAINFOREST · " + scene.index : "RAINFOREST";
    const topWidth = measureTracked(ctx, topLabel, 1.35, "600 7.2px " + FONT_LATIN);
    drawStampText(ctx, topLabel, sw / 2, 36.4, "600 7.2px " + FONT_LATIN, 1.35, "rgba(246,240,225,0.9)");
    ctx.save();
    ctx.fillStyle = "rgba(246,240,225,0.7)";
    ctx.beginPath();
    ctx.arc(sw / 2 - topWidth / 2 - 7.5, 33.8, 1.05, 0, TAU);
    ctx.arc(sw / 2 + topWidth / 2 + 7.5, 33.8, 1.05, 0, TAU);
    ctx.fill();
    ctx.restore();

    const bottomLabel = "haoshu.dev";
    const bottomWidth = measureTracked(ctx, bottomLabel, 1.3, "600 8px " + FONT_LATIN);
    drawStampText(ctx, bottomLabel, sw / 2, 184.4, "600 8px " + FONT_LATIN, 1.3, "rgba(246,240,225,0.9)");
    ctx.save();
    ctx.strokeStyle = "rgba(246,240,225,0.55)";
    ctx.lineWidth = 0.9;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sw / 2 - bottomWidth / 2 - 17, 181.9);
    ctx.lineTo(sw / 2 - bottomWidth / 2 - 7, 181.9);
    ctx.moveTo(sw / 2 + bottomWidth / 2 + 7, 181.9);
    ctx.lineTo(sw / 2 + bottomWidth / 2 + 17, 181.9);
    ctx.stroke();
    ctx.restore();

    // Original scene vignette.
    ctx.save();
    ctx.translate(sw / 2, 108);
    if (scene.motif === "butterfly") drawButterflyMotif(ctx);
    else if (scene.motif === "firefly") drawFireflyMotif(ctx, scene.face);
    else drawMistMotif(ctx);
    ctx.restore();

    // Fine tooth on the printed field.
    ctx.save();
    roundedRectPath(ctx, fx, fy, fw, fh, 2.2);
    ctx.clip();
    const rng = rngFrom(0x9b31c7a1);
    for (let i = 0; i < 260; i++) {
      const x = fx + rng() * fw;
      const y = fy + rng() * fh;
      ctx.fillStyle = rng() > 0.5 ? "rgba(255,250,238,0.06)" : "rgba(0,0,0,0.08)";
      ctx.fillRect(x, y, 0.55, 0.55);
    }
    ctx.restore();

    return canvas;
  }

  function drawStampText(ctx, text, cx, baseline, font, tracking, color) {
    fillTracked(ctx, text, cx, baseline, tracking, font, color, "center");
  }

  // ---------------------------------------------------------------------------
  // Postmark

  function arcText(ctx, text, radius, centerAngle, span, font, color, tracking) {
    const chars = Array.from(text);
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

  function drawPostmarkCenter(ctx, title) {
    const chars = Array.from(title || "雨林");
    ctx.save();
    ctx.fillStyle = RED;
    ctx.strokeStyle = RED;
    // Small sprig above the title.
    ctx.save();
    ctx.translate(0, -38.5);
    ctx.scale(0.9, 0.9);
    ctx.strokeStyle = RED;
    ctx.fillStyle = RED;
    ctx.lineWidth = 1.45;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, 8.5);
    ctx.quadraticCurveTo(0.8, 0.5, -0.6, -7.5);
    ctx.stroke();
    for (const [py, side, len] of [[4.6, 1, 5.6], [2.2, -1, 5.2], [-1.4, 1, 4.6], [-3.4, -1, 4]]) {
      ctx.save();
      ctx.translate(side * 0.5, py);
      ctx.rotate(side * (Math.PI / 2 - 0.65));
      ctx.beginPath();
      ctx.ellipse(0, -len * 0.52, 1.75, len * 0.55, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // The scene name sits as a little two-line chop in the middle.
    let lines;
    if (chars.length <= 2) lines = [chars];
    else {
      const cut = Math.ceil(chars.length / 2);
      lines = [chars.slice(0, cut), chars.slice(cut)];
    }
    const maxLine = Math.max(...lines.map(line => line.length));
    const size = Math.min(22, 47 / Math.max(1, maxLine * 0.92));
    const lineGap = size * 1.14;
    const font = "400 " + size.toFixed(1) + "px " + FONT_WEN;
    ctx.font = font;
    ctx.fillStyle = RED;
    ctx.textBaseline = "middle";
    const startY = lines.length === 1 ? 1 : -11;
    for (let i = 0; i < lines.length; i++) {
      const glyphs = lines[i];
      const spacing = size > 16 ? 3.2 : 1.6;
      const widths = glyphs.map(ch => ctx.measureText(ch).width);
      const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, glyphs.length - 1);
      let cursor = -total / 2;
      const y = startY + i * lineGap;
      for (let j = 0; j < glyphs.length; j++) {
        ctx.fillText(glyphs[j], cursor + widths[j] / 2, y);
        cursor += widths[j] + spacing;
      }
    }
    // A tiny foot-rule closes the composition.
    ctx.strokeStyle = RED;
    ctx.lineWidth = 1.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-8, 32.5);
    ctx.lineTo(8, 32.5);
    ctx.stroke();
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.arc(0, 32.5, 1.45, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function renderPostmark(scene, dateText, footerTop) {
    const S = 2;
    const originX = 1176;
    const originY = footerTop - 10;
    const bw = 436;
    const bh = 306;
    const canvas = document.createElement("canvas");
    canvas.width = bw * S;
    canvas.height = bh * S;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.scale(S, S);
    ctx.translate(-originX, -originY);
    const cx = POSTMARK.x;
    const cy = footerTop + POSTMARK.y;
    const R = POSTMARK.radius;

    ctx.strokeStyle = RED;
    ctx.fillStyle = RED;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Wavy cancellation trails reaching over the stamp.
    const waveStart = cx + R + 3;
    const waveEnd = W - SIDE - 1;
    const waveGap = 14.2;
    const amplitude = 3.4;
    const waveLength = 46;
    ctx.lineWidth = 3.1;
    for (let line = 0; line < 4; line++) {
      const baseY = cy - waveGap * 1.5 + line * waveGap;
      ctx.beginPath();
      for (let x = waveStart; x <= waveEnd; x += 2) {
        const local = x - waveStart;
        const fade = Math.min(1, local / 16);
        const y = baseY - local * 0.012 + Math.sin((local / waveLength) * TAU - 0.5) * amplitude * fade;
        if (x === waveStart) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(POSTMARK.turn);

    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.stroke();

    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, R - 15, 0, TAU);
    ctx.stroke();

    const bandRadius = R - 7.9;
    arcText(ctx, dateText, bandRadius, -Math.PI / 2, 1.8, "600 13.8px " + FONT_LATIN, RED, 2.4);
    arcText(ctx, "RAINFOREST POST", bandRadius, Math.PI / 2, 2.1, "600 11.8px " + FONT_LATIN, RED, 1.8);

    // Side ornaments in the band.
    ctx.fillStyle = RED;
    for (const x of [-(R - 7.9), R - 7.9]) {
      ctx.beginPath();
      ctx.arc(x, 0, 1.7, 0, TAU);
      ctx.fill();
    }

    drawPostmarkCenter(ctx, scene.title);
    ctx.restore();

    // Rubber-stamp voids: sparse pores in the ink only.
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000";
    const rng = rngFrom(0x3a7c41d9);
    for (let i = 0; i < 300; i++) {
      const x = originX + rng() * bw;
      const y = originY + rng() * bh;
      const r = 0.35 + rng() * rng() * 1.15;
      ctx.globalAlpha = 0.2 + rng() * 0.42;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    return { canvas, x: originX, y: originY, w: bw, h: bh };
  }

  // ---------------------------------------------------------------------------
  // Footer: pressed fern, stamp, postmark and caption

  function drawFern(ctx, fern, footerTop) {
    if (!fern || !fern.naturalWidth || !fern.naturalHeight) return;
    const height = 224;
    const width = height * fern.naturalWidth / fern.naturalHeight;
    ctx.save();
    ctx.translate(1484, footerTop + 149);
    ctx.rotate(0.45);
    ctx.globalAlpha = 0.94;
    ctx.shadowColor = "rgba(38,32,16,0.25)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 4;
    ctx.shadowOffsetX = 1;
    ctx.drawImage(fern, -width / 2, -height / 2, width, height);
    ctx.restore();
  }

  function drawStamp(ctx, stamp, footerTop) {
    if (!stamp) return;
    ctx.save();
    ctx.translate(1444, footerTop + 143);
    ctx.rotate(-0.066);
    ctx.shadowColor = "rgba(44,34,18,0.34)";
    ctx.shadowBlur = 13;
    ctx.shadowOffsetY = 6;
    ctx.shadowOffsetX = 1;
    ctx.drawImage(stamp, -STAMP_W * STAMP_ZOOM / 2, -STAMP_H * STAMP_ZOOM / 2, STAMP_W * STAMP_ZOOM, STAMP_H * STAMP_ZOOM);
    ctx.restore();
  }

  function drawCaption(ctx, layout, scene, dateText) {
    const F = layout.footerTop;
    const x = layout.mountX + 11;

    const titleFont = "400 84px " + FONT_WEN;
    const titleBase = F + 140;
    const titleWidth = fillTracked(ctx, scene.title, x, titleBase, 6, titleFont, INK, "left");

    // A small hand-inked cinnabar mark, like a brushed asterisk.
    const markX = x + titleWidth + 26;
    const markY = titleBase - 57;
    ctx.save();
    ctx.strokeStyle = RED;
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.moveTo(markX, markY - 9);
    ctx.quadraticCurveTo(markX + 1.2, markY - 2, markX, markY + 8);
    ctx.moveTo(markX - 7.5, markY - 3.5);
    ctx.quadraticCurveTo(markX - 1, markY - 1.5, markX + 7.5, markY + 2.5);
    ctx.moveTo(markX - 6, markY + 5.5);
    ctx.quadraticCurveTo(markX - 1.5, markY + 2, markX + 4.5, markY - 5.5);
    ctx.stroke();
    ctx.restore();

    const metaBase = titleBase + 62;
    const dateFont = "italic 400 35px " + FONT_DATE;
    const dateWidth = fillTracked(ctx, dateText, x + 1, metaBase, 0.9, dateFont, INK, "left");
    const dotX = x + 1 + dateWidth + 21;
    ctx.save();
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.arc(dotX, metaBase - 11.5, 3.2, 0, TAU);
    ctx.fill();
    ctx.restore();
    const domainFont = "600 25px " + FONT_LATIN;
    fillTracked(ctx, "haoshu.dev", dotX + 21, metaBase - 1.5, 1.4, domainFont, SOFT, "left");
  }

  function paintFooter(ctx, layout, scene, dateText, resources) {
    const F = layout.footerTop;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, F + 1, W, FOOT - 1);
    ctx.clip();

    drawFern(ctx, resources.fern, F);
    const stamp = renderStamp(scene);
    drawStamp(ctx, stamp, F);

    const postmark = renderPostmark(scene, dateText, F);
    if (postmark) {
      ctx.save();
      ctx.globalAlpha = 0.94;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(postmark.canvas, postmark.x, postmark.y, postmark.w, postmark.h);
      ctx.restore();
    }

    drawCaption(ctx, layout, scene, dateText);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Composition and PNG export

  function compose(snapshot, scene, dateText, paper, fern) {
    const photoW = W - SIDE * 2 - MAT * 2;
    const photoH = Math.max(1, Math.round(photoW * snapshot.height / snapshot.width));
    const mountX = SIDE;
    const mountY = TOP;
    const mountW = photoW + MAT * 2;
    const mountH = photoH + MAT * 2;
    const footerTop = mountY + mountH;
    const H = footerTop + FOOT;

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d", { alpha: false }) || canvas.getContext("2d");
    if (!ctx) throw new Error("Unable to create a 2D canvas for the postcard.");

    const layout = {
      mountX, mountY, mountW, mountH,
      photoX: mountX + MAT, photoY: mountY + MAT, photoW, photoH,
      footerTop, height: H
    };

    paintPaper(ctx, H, paper);
    paintMount(ctx, layout, snapshot);
    paintFooter(ctx, layout, scene, dateText, { paper, fern });
    return canvas;
  }

  function canvasToPng(canvas) {
    return new Promise((resolve, reject) => {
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
          reject(err instanceof Error ? err : new Error("Unable to export the postcard as PNG."));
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
        reject(err instanceof Error ? err : new Error("Unable to export the postcard as PNG."));
      }
    });
  }

  window.makeRainPostcard = makeRainPostcard;
})();
