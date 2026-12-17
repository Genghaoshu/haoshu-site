"use strict";

const TAU = 2 * Math.PI;
const speed = 16; // cm/s in a pond 100 cm wide
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const $ = id => document.getElementById(id);
const attenuation = distance => 1 / Math.sqrt(1 + .085 * distance);
const packet = (d, age) => 1.4 * Math.exp(-age * .78 - d * d) * Math.cos(3.52 * d);

// Each steady source contributes two coefficients per pixel. The spatial
// terms change only when a source moves or the wave settings change.
class Pond {
  constructor(canvas, w, h) {
    canvas.width = this.w = w;
    canvas.height = this.h = h;
    this.scale = w / 100;
    this.ctx = canvas.getContext("2d", {alpha: false});
    this.image = this.ctx.createImageData(w, h);
    this.cosine = new Float32Array(w * h);
    this.sine = new Float32Array(w * h);
    this.field = new Float32Array(w * h);
    this.profile = new Float32Array(Math.ceil(Math.hypot(w, h)) + 2);
    this.reflection = this.canopy();
  }

  // Seeded, multi-scale noise gives the water patches of reflected light.
  canopy() {
    const {w, h} = this;
    const light = new Float32Array(w * h);
    let seed = 235;
    for (let n = 4; n <= 128; n *= 2) {
      const grid = Float32Array.from({length: (n + 1) ** 2}, () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296 - .5;
      });
      const weight = 106 / Math.sqrt(n);
      for (let y = 0; y < h; y++) {
        const v = y * n / h, j = Math.floor(v), dy = v - j;
        const b = dy * dy * (3 - 2 * dy);
        for (let x = 0; x < w; x++) {
          const u = x * n / w, i = Math.floor(u), dx = u - i;
          const a = dx * dx * (3 - 2 * dx);
          const p = j * (n + 1) + i, q = p + n + 1;
          light[y * w + x] += weight * (
            (1 - b) * ((1 - a) * grid[p] + a * grid[p + 1]) +
            b * ((1 - a) * grid[q] + a * grid[q + 1]));
        }
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const u = x / w, v = y / h;
        const sun = Math.exp(-6 * ((u - .64) ** 2 + (v - .24) ** 2));
        const edge = (u - .5) ** 2 + (v - .48) ** 2;
        light[y * w + x] += 36 + 41 * sun - 74 * edge;
      }
    }
    return light;
  }

  configure({a, b, wavelength, phase, rain}) {
    this.period = wavelength * this.scale;
    this.k = TAU / this.period;
    this.cosine.fill(0);
    this.sine.fill(0);
    if (rain) return;
    const {w, h, k, scale} = this;
    // Interpolate between adjacent samples to avoid rings of pixel noise
    // when the water normals are calculated from neighbouring heights.
    const table = new Float32Array(this.profile.length * 2);
    const sine = new Float32Array(table.length);
    for (const source of [a, b]) {
      const angle = source === a ? 0 : phase * TAU / 360;
      for (let i = 0; i < table.length; i++) {
        const r = i / 2;
        const envelope = attenuation(r / scale);
        table[i] = Math.cos(k * r + angle) * envelope;
        sine[i] = Math.sin(k * r + angle) * envelope;
      }
      for (let y = 0; y < h; y++) {
        const dy = y - source.y * h;
        for (let x = 0; x < w; x++) {
          const dx = x - source.x * w;
          const distance = 2 * Math.sqrt(dx * dx + dy * dy);
          const index = Math.floor(distance), fraction = distance - index;
          const p = y * w + x;
          this.cosine[p] += table[index] + fraction * (table[index + 1] - table[index]);
          this.sine[p] += sine[index] + fraction * (sine[index + 1] - sine[index]);
        }
      }
    }
  }

  // A tap creates a short, radially travelling wave packet. Only evaluate
  // the annulus that the packet occupies. Its energy dissipates over time.
  addDrop(drop) {
    const {w, h, field, scale, profile} = this;
    const x0 = Math.round(drop.x * w), y0 = Math.round(drop.y * h);
    const radius = drop.age * speed * scale;
    const spread = drop.length * scale * .56;
    const outer = Math.min(profile.length - 2, Math.ceil(radius + 2.7 * spread));
    const inner = Math.max(0, Math.floor(radius - 2.7 * spread));
    for (let i = inner; i <= outer + 1; i++) {
      profile[i] = packet((i - radius) / spread, drop.age);
    }
    for (let y = Math.max(0, y0 - outer); y <= Math.min(h - 1, y0 + outer); y++) {
      const dy2 = (y - y0) ** 2;
      const right = Math.floor(Math.sqrt(outer * outer - dy2));
      const gap = Math.ceil(Math.sqrt(Math.max(0, inner * inner - dy2)));
      for (let x = Math.max(0, x0 - right); x <= Math.min(w - 1, x0 + right); x++) {
        if (x > x0 - gap && x < x0 + gap) x = x0 + gap;
        if (x >= w) break;
        const distance = Math.sqrt((x - x0) ** 2 + dy2);
        const i = Math.floor(distance);
        field[y * w + x] += profile[i] + (distance - i) * (profile[i + 1] - profile[i]);
      }
    }
  }

  draw(state) {
    const {w, h, cosine, sine, field, reflection, image, k} = this;
    const c = Math.cos(state.angle), s = Math.sin(state.angle);
    for (let p = 0; p < field.length; p++) field[p] = c * cosine[p] + s * sine[p];
    for (const drop of state.drops) this.addDrop(drop);

    // Surface normals deflect the reflected canopy. The slope towards the
    // light picks out a narrow silver edge on each moving wave.
    const pixels = image.data;
    const slope = .5 / k;
    for (let y = 0; y < h; y++) {
      const north = Math.max(0, y - 1) * w, south = Math.min(h - 1, y + 1) * w;
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        const dx = (field[p + (x < w - 1 ? 1 : 0)] - field[p - (x ? 1 : 0)]) * slope;
        const dy = (field[south + x] - field[north + x]) * slope;
        const rx = clamp(Math.round(x + dx * w * .023), 0, w - 1);
        const ry = clamp(Math.round(y + dy * w * .023), 0, h - 1);
        const sun = reflection[ry * w + rx];
        const facing = -.48 * dx + .82 * dy;
        const rise = Math.max(0, field[p]);
        const crest = clamp(rise * 1.4, 0, 1);
        const highlight = Math.max(0, 1 - Math.abs(facing - .22) * 5.5);
        const glint = crest * highlight ** 2 * (55 + Math.max(0, sun));
        const body = clamp(20 + sun * .67 + 36 * field[p] + 29 * facing + rise ** 3 * 26, 0, 172);
        const gleam = Math.max(0, body - 100);
        pixels[4 * p] = body * .08 + gleam * 1.38 + glint;
        pixels[4 * p + 1] = 17 + body * 1.09 + glint * .94;
        pixels[4 * p + 2] = 19 + body * .99 + glint * .84;
        pixels[4 * p + 3] = 255;
      }
    }
    this.ctx.putImageData(image, 0, 0);
  }

}

function defaults() {
  return {
    a: {x: .3125, y: .435}, b: {x: .6875, y: .435},
    rain: false, rate: 2, angle: .45, wavelength: 11, phase: 0, drops: []
  };
}

const water = $("water");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let pond, state = defaults();
let running = !motion.matches, visible = true, dirty = true;
let previous = 0, frame = 0, nextDrop = 0;

function locate(element, point) {
  element.style.left = point.x * 100 + "%";
  element.style.top = point.y * 100 + "%";
}

function positionPins() {
  const {a, b} = state;
  locate($("a"), a);
  locate($("b"), b);
  locate($("mid"), {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2});
}

function updateControls() {
  const {rain, rate, phase, wavelength} = state;
  $("pair").hidden = $("trace").hidden = $("phase").hidden = rain;
  $("hint").hidden = $("shower").hidden = !rain;
  $("waves").setAttribute("aria-pressed", String(!rain));
  $("rain").setAttribute("aria-pressed", String(rain));
  $("intro").textContent = rain
    ? "点一下水面，或按住横向划过，画出一串水纹。选择手动，等水面静下来再落雨。"
    : "拖动 A、B 改变波源的位置。切换到反相，看看两点正中间的水面会怎样。";
  $("angle").value = phase + "°";
  $("rate").value = rate ? "平均每秒 " + rate + " 滴" : "点按落雨";
  $("gain").value = (2 * Math.cos(phase * TAU / 720)).toFixed(2) + " 倍";
  $("length").value = wavelength;
  $("length").style.setProperty("--fill", (wavelength - 5) / 15 * 100 + "%");
  $("wavelength").value = wavelength + " cm";
  $("length").setAttribute("aria-valuetext", wavelength + " 厘米");
  for (const b of document.querySelectorAll("[data-phase]")) {
    b.setAttribute("aria-pressed", String(+b.dataset.phase === phase));
  }
  for (const b of document.querySelectorAll("[data-rate]")) {
    b.setAttribute("aria-pressed", String(+b.dataset.rate === rate));
  }
  $("play").title = running ? "暂停" : "播放";
  $("play").setAttribute("aria-label", $("play").title);
  $("play").classList.toggle("stopped", !running);
  $("playIcon").setAttribute("d", running ? "M8 5v14m8-14v14" : "M7 4v16l13-8Z");
  positionPins();
}

function drawTrace() {
  // Sample the exact chord in centimetres. Nearest-pixel sampling can
  // move the midpoint off the nodal line after dragging either source.
  const {a, b, phase, angle, wavelength, drops} = state;
  const depth = 100 * pond.h / pond.w;
  const length = Math.hypot((b.x - a.x) * 100, (b.y - a.y) * depth);
  const wave = (r, shift) => attenuation(r) * Math.cos(TAU * r / wavelength + shift - angle);
  let path = "";
  for (let i = 0; i <= 200; i++) {
    const f = i / 200;
    let sample = wave(f * length, 0) + wave((1 - f) * length, phase * TAU / 360);
    for (const drop of drops) {
      const distance = Math.hypot((a.x + (b.x - a.x) * f - drop.x) * 100,
        (a.y + (b.y - a.y) * f - drop.y) * depth);
      sample += packet((distance - speed * drop.age) / (drop.length * .56), drop.age);
    }
    const y = clamp(27 - 12 * sample, 2, 52).toFixed(2);
    path += (i ? "L" : "M") + i * 2.5 + " " + y;
    if (i === 100) $("dot").setAttribute("cy", y);
  }
  $("profile").setAttribute("d", path);
}

function requestDraw() {
  if (!frame && visible && !document.hidden) frame = requestAnimationFrame(render);
}

function disturb(x, y, age = 0) {
  state.drops.push({x, y, age, length: state.wavelength});
  if (state.drops.length > 20) state.drops.shift();
  requestDraw();
}

function advance(seconds) {
  state.angle = (state.angle + TAU * seconds * speed / state.wavelength) % TAU;
  for (const drop of state.drops) drop.age += seconds;
  state.drops = state.drops.filter(d => d.age < 3.75);
  if (state.rain && state.rate) {
    nextDrop -= seconds;
    if (nextDrop <= 0) {
      disturb(.04 + Math.random() * .92, .06 + Math.random() * .88);
      nextDrop = (.48 + Math.random() * 1.04) / state.rate;
    }
  }
}

function render(now) {
  frame = 0;
  if (!pond || !visible || document.hidden) return;
  if (running && previous && now - previous < 30 && !dirty) return requestDraw();
  if (running && previous) advance(Math.min(.08, (now - previous) / 1000));
  previous = now;
  if (dirty) {
    pond.configure(state);
    dirty = false;
  }
  pond.draw(state);
  if (!state.rain) drawTrace();
  if (running && (!state.rain || state.rate || state.drops.length)) requestDraw();
}

function resize() {
  const {clientWidth: width, clientHeight: height} = water;
  if (!width || !height) return;
  const ratio = Math.min(devicePixelRatio, Math.sqrt(318000 / (width * height)));
  const w = Math.round(width * ratio), h = Math.round(height * ratio);
  if (pond && w === pond.w && h === pond.h) return;
  pond = new Pond(water, w, h);
  const a = bounded(state.a.x, state.a.y), b = bounded(state.b.x, state.b.y);
  if (separated(a, b)) {
    state.a = a;
    state.b = b;
  } else {
    const origin = defaults();
    state.a = origin.a;
    state.b = origin.b;
  }
  positionPins();
  previous = 0;
  dirty = true;
  requestDraw();
}

function revise() {
  dirty = true;
  updateControls();
  requestDraw();
}

function changeMode(rain) {
  if (rain === state.rain) return;
  state.rain = rain;
  state.drops = [];
  if (rain && state.rate) {
    disturb(.3, .39, .94);
    disturb(.64, .55, .46);
    nextDrop = .5 / state.rate;
  }
  revise();
}

$("waves").addEventListener("click", () => changeMode(false));
$("rain").addEventListener("click", () => changeMode(true));
$("phase").addEventListener("click", event => {
  const button = event.target.closest("[data-phase]");
  if (!button) return;
  state.phase = +button.dataset.phase;
  state.drops = [];
  revise();
});
$("shower").addEventListener("click", event => {
  const button = event.target.closest("[data-rate]");
  if (!button) return;
  state.rate = +button.dataset.rate;
  nextDrop = 0;
  updateControls();
  requestDraw();
});
$("length").addEventListener("input", event => {
  state.wavelength = event.target.valueAsNumber;
  for (const drop of state.drops) drop.length = state.wavelength;
  revise();
});
$("drop").addEventListener("click", () => disturb(.15 + Math.random() * .7, .24 + Math.random() * .44));
$("reset").addEventListener("click", () => {
  state = defaults();
  $("status").textContent = "";
  previous = 0;
  revise();
});

function playback(on) {
  running = on;
  previous = 0;
  updateControls();
  requestDraw();
}
$("play").addEventListener("click", () => playback(!running));
motion.addEventListener("change", event => playback(!event.matches));

function bounded(x, y) {
  const w = water.clientWidth, h = water.clientHeight;
  x = clamp(x, 32 / w, 1 - 32 / w);
  y = clamp(y, (w < 500 ? 78 : 98) / h, 1 - (h < 500 ? 105 : 162) / h);
  return {x, y};
}
function separated(a, b) {
  return Math.hypot((a.x - b.x) * water.clientWidth, (a.y - b.y) * water.clientHeight) >= 65;
}
function constrain(id, x, y) {
  const point = bounded(x, y);
  if (!separated(point, state[id === "a" ? "b" : "a"])) return;
  state[id] = point;
  positionPins();
  dirty = true;
  requestDraw();
}

function coordinates(event) {
  const r = water.getBoundingClientRect();
  return {x: clamp((event.clientX - r.left) / r.width, 0, 1), y: clamp((event.clientY - r.top) / r.height, 0, 1)};
}
let drag;
$("surface").addEventListener("pointerdown", event => {
  if (event.button !== 0 || !event.isPrimary) return;
  const {x, y} = coordinates(event);
  const pin = event.target.closest(".pin")?.id;
  event.target.setPointerCapture(event.pointerId);
  drag = {pin, id: event.pointerId, x, y, start: event.timeStamp};
  if (pin) {
    drag.dx = state[pin].x - x;
    drag.dy = state[pin].y - y;
  } else disturb(x, y);
});
$("surface").addEventListener("pointermove", event => {
  if (event.pointerId !== drag?.id) return;
  const {x, y} = coordinates(event);
  if (drag.pin) return constrain(drag.pin, x + drag.dx, y + drag.dy);
  if (event.timeStamp - drag.start > 68 && Math.hypot(x - drag.x, y - drag.y) > .03) {
    disturb(x, y);
    Object.assign(drag, {x, y, start: event.timeStamp});
  }
});
$("surface").addEventListener("lostpointercapture", () => { drag = null; });

for (const id of ["a", "b"]) {
  $(id).addEventListener("keydown", event => {
    const arrow = {ArrowUp:[0,-1], ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowRight:[1,0]}[event.key];
    if (!arrow) return;
    event.preventDefault();
    const step = event.shiftKey ? .05 : .0125;
    constrain(id, state[id].x + step * arrow[0], state[id].y + step * arrow[1]);
  });
}
water.addEventListener("keydown", event => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    disturb(.5, .5);
  }
});

$("save").addEventListener("click", () => {
  const canvas = document.createElement("canvas");
  const size = 1800 / Math.max(pond.w, pond.h);
  const print = new Pond(canvas, Math.round(pond.w * size), Math.round(pond.h * size));
  print.configure(state);
  print.draw(state);
  canvas.toBlob(blob => {
    if (!blob) {
      $("status").textContent = "图片生成失败，请重试。";
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "haoshu-ripples.png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  });
});

new ResizeObserver(resize).observe(water);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  previous = 0;
  requestDraw();
}).observe(water);
document.addEventListener("visibilitychange", () => {
  previous = 0;
  requestDraw();
});
if (new URLSearchParams(location.search).get("phase") === "180") state.phase = 180;
updateControls();
resize();
