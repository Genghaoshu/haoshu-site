"use strict";

// Keep the same sequence of choices while editing so changes to the shape are clear.
function randomStream(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function makeFern(count, bend, size, seed) {
  const random = randomStream(seed);
  const points = new Float32Array(count * 2);
  const a = 0.851 * Math.cos(bend * Math.PI / 180);
  const b = 0.851 * Math.sin(bend * Math.PI / 180);
  let x = 0, y = 0;
  for (let i = 0; i < points.length; i += 2) {
    const r = random();
    if (r < 0.01) {
      x = 0;
      y *= 0.16;
    } else if (r < 0.86) {
      [x, y] = [a * x + b * y, a * y - b * x + 1.6];
    } else if (r < 0.93) {
      [x, y] = [size * (0.20 * x - 0.26 * y), size * (0.23 * x + 0.22 * y) + 1.6];
    } else {
      [x, y] = [size * (-0.15 * x + 0.28 * y), size * (0.26 * x + 0.24 * y) + 0.44];
    }
    points[i] = x;
    points[i + 1] = y;
  }
  return points;
}

// Fit the rotated leaf to the frame, even at extreme slider positions.
function fit(points, width, height, angle) {
  const cos = Math.cos(angle * Math.PI / 180);
  const sin = Math.sin(angle * Math.PI / 180);
  let left = 0, right = 0, top = 0, bottom = 0;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], y = points[i + 1];
    const u = cos * x + sin * y, v = sin * x - cos * y;
    left = Math.min(left, u);
    right = Math.max(right, u);
    top = Math.min(top, v);
    bottom = Math.max(bottom, v);
    points[i] = u;
    points[i + 1] = v;
  }
  const scale = 0.86 * Math.min(width / (right - left), height / (bottom - top));
  const dx = (width - (left + right) * scale) / 2;
  const dy = (height - (top + bottom) * scale) / 2;
  for (let i = 0; i < points.length; i += 2) {
    points[i] = dx + points[i] * scale;
    points[i + 1] = dy + points[i + 1] * scale;
  }
}

function backdrop(ctx) {
  const { width, height } = ctx.canvas;
  const random = randomStream(42);
  const radius = Math.max(width, height) * 0.78;
  const light = ctx.createRadialGradient(width * .45, height * .40, 0, width * .45, height * .4, radius);
  light.addColorStop(0, "#135041");
  light.addColorStop(.58, "#082e27");
  light.addColorStop(1, "#041915");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, width, height);
  // Soft out-of-focus moisture behind the plotted points.
  for (let i = 0; i < 75; i++) {
    const x = width * random(), y = height * random(), r = radius * (.008 + random() ** 2 * .12);
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, "#9fdc8d13");
    glow.addColorStop(.66, "#9fdc8d0b");
    glow.addColorStop(1, "#9fdc8d00");
    ctx.fillStyle = glow;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 340; i++) {
    ctx.globalAlpha = random() ** 2 * .45;
    ctx.fillStyle = "#eaffae";
    ctx.beginPath();
    ctx.arc(random() * width, random() * height, radius * (.0006 + .002 * random()), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function prepare(ctx, { count, bend, size, angle, seed }) {
  const { width, height } = ctx.canvas;
  const points = makeFern(count, bend, size, seed);
  fit(points, width, height, angle);
  backdrop(ctx);
  const ink = ctx.createLinearGradient(width * .35, height, width * .65, 0);
  ink.addColorStop(0, "#56d8a4");
  ink.addColorStop(.55, "#acf796");
  ink.addColorStop(1, "#efffa6");
  const dot = Math.max(1, Math.min(width, height) / 630);
  ctx.fillStyle = ink;
  return (start, end) => {
    ctx.globalAlpha = .65;
    for (let i = start * 2; i < end * 2; i += 2) {
      ctx.fillRect(points[i], points[i + 1], dot, dot);
    }
    ctx.globalAlpha = 1;
  };
}

function startLab() {
  const canvas = document.querySelector("#fern");
  const ctx = canvas.getContext("2d", { alpha: false });
  const form = document.querySelector("#controls");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let angle = 18, seed = 13, frame, drag;

  function settings() {
    return {
      count: form.elements.count.valueAsNumber,
      bend: form.elements.bend.valueAsNumber,
      size: form.elements.size.valueAsNumber / 100,
      angle, seed
    };
  }

  function refreshControls() {
    const units = { bend: "°", size: "%", count: "" };
    for (const input of form.querySelectorAll("input")) {
      const value = input.valueAsNumber.toLocaleString("zh-CN") + units[input.id];
      input.previousElementSibling.value = value;
      input.setAttribute("aria-valuetext", value);
      input.style.setProperty("--fill", ((input.value - input.min) / (input.max - input.min)) * 100 + "%");
    }
  }

  function render(animate = false) {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      canvas.setAttribute("aria-valuenow", Math.round(angle));
      canvas.setAttribute("aria-valuetext", Math.round(angle) + "°");
      const options = settings();
      const paint = prepare(ctx, options);
      if (!animate || reduce.matches) {
        paint(0, options.count);
        return;
      }
      const started = performance.now();
      let done = 0;
      function grow(now) {
        const t = Math.min(1, Math.max(0, (now - started) / 1150));
        const end = Math.round(options.count * t * t);
        paint(done, end);
        done = end;
        if (t < 1) frame = requestAnimationFrame(grow);
      }
      frame = requestAnimationFrame(grow);
    });
  }

  new ResizeObserver(() => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * ratio), height = Math.round(canvas.clientHeight * ratio);
    if (width === canvas.width && height === canvas.height) return;
    canvas.width = width;
    canvas.height = height;
    render();
  }).observe(canvas);

  function rotate(value) {
    angle = ((value + 180) % 360 + 360) % 360 - 180;
    render();
  }
  canvas.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { start: e.clientX, angle, id: e.pointerId };
  });
  canvas.addEventListener("pointermove", e => {
    if (e.pointerId === drag?.id) rotate(drag.angle + 360 * (e.clientX - drag.start) / canvas.clientWidth);
  });
  canvas.addEventListener("lostpointercapture", () => { drag = null; });
  canvas.addEventListener("keydown", e => {
    const steps = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 };
    if (!Object.hasOwn(steps, e.key)) return;
    e.preventDefault();
    rotate(angle + steps[e.key]);
  });
  form.addEventListener("input", () => { refreshControls(); render(); });
  form.addEventListener("reset", () => {
    angle = 18;
    seed = 13;
    // A form reset clears <output> as well as resetting the ranges.
    requestAnimationFrame(refreshControls);
    render();
  });
  document.querySelector("#draw").addEventListener("click", () => {
    seed++;
    render(true);
  });
  document.querySelector("#save").addEventListener("click", () => {
    const output = document.createElement("canvas");
    const ratio = 2400 / Math.max(canvas.width, canvas.height);
    output.width = Math.round(canvas.width * ratio);
    output.height = Math.round(canvas.height * ratio);
    const options = settings();
    prepare(output.getContext("2d"), options)(0, options.count);
    output.toBlob(blob => {
      if (!blob) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "haoshu-fern.png";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
  });
  refreshControls();
}

if (new URLSearchParams(location.search).get("points") === "1000") {
  document.getElementById("count").value = "1000";
}
startLab();
