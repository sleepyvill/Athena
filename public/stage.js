import { createWave } from './wave.js';
const sky = document.querySelector('#sky'),
  ctx = sky.getContext('2d');
const character = document.querySelector('#character');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let wave = document.querySelector('#wave'),
  gpu,
  lines;
function fallback() {
  const replacement = wave.cloneNode();
  wave.replaceWith(replacement);
  wave = replacement;
  gpu = undefined;
  lines = wave.getContext('2d');
  geometry = '';
  invalidate();
}
const drawer = document.querySelector('#drawer');
const sparkles = Array.from({ length: 49 }, (_, index) => {
  const point = document.createElement('i');
  document.querySelector('#motion').append(point);
  return { point, i: index + 1 };
});
let width, height, cx, cy, r, pixel, coefficients, bandHeight, geometry;
let volume = 0,
  speaking = false,
  phase = 0,
  lastFrame = 0,
  lastSparkles = 0;
let frame,
  blinkTimer,
  dirty = true;
const paused = () => document.hidden || drawer.open;
let remoteVolume = 0;
export function remoteLevel(value) {
  remoteVolume = value;
  if (!reduced.matches) schedule();
}
const active = () => speaking || volume > 0 || remoteVolume > 0;
export function getLevel() {
  return Math.max(volume, remoteVolume);
}

export function level(value = 0, voice = false) {
  const wasActive = active();
  volume = Math.min(1, value);
  character.style.setProperty('--voice', volume.toFixed(2));
  if (speaking !== voice) {
    speaking = voice;
    character.classList.toggle('speaking', voice);
  }
  if (wasActive !== active()) schedule();
}
function star(x, y, size, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - size);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.quadraticCurveTo(x, y, x + Math.cos(a) * size, y + Math.sin(a) * size);
  }
  ctx.fill();
}
function resize() {
  const rect = character.getBoundingClientRect();
  const key = [innerWidth, innerHeight, devicePixelRatio, rect.x, rect.y, rect.width, rect.height].join(
    ','
  );
  if (key === geometry) return;
  geometry = key;
  width = innerWidth;
  height = innerHeight;
  pixel = Math.min(devicePixelRatio, 2);
  sky.width = width * pixel;
  sky.height = height * pixel;
  ctx.scale(pixel, pixel);
  cx = rect.x + rect.width / 2;
  cy = rect.y + rect.height * 0.49;
  r = Math.min(rect.width, rect.height) * 0.456;
  let seed = 81;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < Math.min(1900, (width * height) / 880); i++) {
    const x = rand() * width,
      y = rand() * height,
      s = rand();
    ctx.fillStyle = 'rgba(226,213,255,' + (0.14 + rand() * 0.62) + ')';
    if (s > 0.987) star(x, y, 2 + rand() * 4, '#decaffbe');
    else {
      ctx.beginPath();
      ctx.arc(x, y, s * s * 1.1 + 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.save();
  ctx.translate(cx, cy);
  const g = ctx.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, '#ffdfaeaf');
  g.addColorStop(0.7, '#dbbaff61');
  g.addColorStop(1, '#bf8aff00');
  ctx.strokeStyle = g;
  for (const [size, weight] of [
    [1, 0.9],
    [1.045, 0.55],
    [1.16, 0.4]
  ]) {
    ctx.lineWidth = weight;
    ctx.beginPath();
    ctx.arc(0, 0, r * size, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 144; i++) {
    ctx.rotate(Math.PI / 72);
    ctx.lineWidth = i % 6 === 0 ? 1 : 0.6;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.05);
    ctx.lineTo(0, -r * (i % 6 === 0 ? 1.089 : 1.065));
    ctx.stroke();
  }
  for (const side of [-1, 1]) {
    for (const [angle, rad, size] of [
      [0.77, 1.045, 8],
      [0.38, 1.16, 12],
      [0.24, 1, 4],
      [-0.37, 1.16, 6],
      [0.53, 1.49, 6],
      [0.72, 1.9, 4],
      [-0.19, 1.84, 5]
    ]) {
      const x = side * Math.cos(angle) * r * rad,
        y = -Math.sin(angle) * r * rad;
      ctx.shadowColor = '#ffc790';
      ctx.shadowBlur = 12;
      star(x, y, size, '#ffe9b7');
    }
  }
  ctx.restore();
  // Cache the spatial terms of the original 32 sine curves. Each frame
  // needs only two time-dependent sine/cosine pairs for all the points.
  if (!gpu) {
    coefficients = [];
    const columns = Math.floor((width + 5) / 5) + 1;
    for (let k = 0; k < 32; k++) {
      const f = k / 31;
      const row = new Float32Array(columns * 4);
      for (let i = 0; i < columns; i++) {
        const d = (i * 5 - cx) / Math.max(r, 115),
          env = Math.exp(-0.12 * d * d);
        const a = d * 2.9 + f * 1.6,
          b = 5 * d + 4 * f,
          c = 2 * d + f;
        row.set(
          [
            env * (Math.sin(a) + 0.45 * Math.cos(c)),
            env * (Math.cos(a) - 0.45 * Math.sin(c)),
            env * 0.68 * Math.sin(b),
            env * 0.68 * Math.cos(b)
          ],
          i * 4
        );
      }
      coefficients.push(row);
    }
  }
  for (const { point, i } of sparkles) point.style.left = ((i * 197.399) % width) - 4 + 'px';
  bandHeight = 0;
  dirty = true;
}
function drawWave(t) {
  // Bound the canvas to the maximum possible amplitude. The high-DPI sky
  // and halo are untouched until the viewport or portrait geometry changes.
  const half = Math.ceil(r * (active() ? 0.41 : 0.19) * 2.13) + 2;
  if (bandHeight !== half * 2) {
    bandHeight = half * 2;
    wave.style.top = cy + r * 0.32 - half + 'px';
    wave.style.height = bandHeight + 'px';
    wave.width = Math.ceil(width * pixel);
    wave.height = Math.ceil(bandHeight * pixel);
    if (gpu) gpu.resize(width, bandHeight, cx, r);
    else {
      lines.scale(wave.width / width, wave.height / bandHeight);
      lines.globalCompositeOperation = 'lighter';
      const glow = lines.createLinearGradient(0, 0, width, 0);
      for (const [p, c] of [
        [0, '#966cff08'],
        [0.18, '#9d8dffb0'],
        [0.42, '#deb6ffd4'],
        [0.64, '#a796ffd4'],
        [0.84, '#b980ffb0'],
        [1, '#966cff08']
      ])
        glow.addColorStop(p, c);
      lines.strokeStyle = glow;
    }
  }
  const amp = r * (0.19 + 0.22 * Math.max(volume, remoteVolume));
  if (gpu) return gpu.draw(t, amp);
  lines.clearRect(0, 0, width, bandHeight);
  const a = amp * Math.cos(t),
    b = amp * Math.sin(t),
    c = amp * Math.cos(-0.8 * t),
    d = amp * Math.sin(-0.8 * t);
  for (const [k, row] of coefficients.entries()) {
    lines.globalAlpha = k % 10 === 0 ? 0.65 : 0.14;
    lines.lineWidth = k % 10 === 0 ? 1 : 0.6;
    lines.beginPath();
    for (let j = 0, x = 0; j < row.length; j += 4, x += 5)
      lines.lineTo(x, half + row[j] * a + row[j + 1] * b + row[j + 2] * c + row[j + 3] * d);
    lines.stroke();
  }
}
function drawSparkles(t) {
  for (const { point, i } of sparkles) {
    const y = (i * 137.78 + height - ((t * 7) % height)) % height;
    // Avoid interpolating through the whole viewport on wraparound.
    point.style.transition =
      dirty || y > point.previous + height / 2 ? 'none' : 'transform 380ms linear, opacity 380ms linear';
    point.previous = y;
    point.style.transform = 'translateY(' + (y - 4) + 'px) scale(' + (i % 5 ? 0.425 : 1) + ')';
    point.style.opacity = reduced.matches ? 0 : 0.42 + 0.37 * Math.sin(i + t * 3);
  }
}
let target = 0;
let fps = Number(localStorage.athenaFps) || 60;
export function setMotion(value) {
  fps = [30, 60, 90].includes(Number(value)) ? Number(value) : 60;
  localStorage.athenaFps = String(fps);
  resume();
}
function draw(now) {
  frame = 0;
  if (paused()) return;
  resizeIfNeeded();
  const live = active();
  const interval = 1000 / (gpu ? fps : Math.min(30, fps));
  if (!dirty && now + 1 < target && !reduced.matches) {
    schedule();
    return;
  }
  target = now - target > interval ? now + interval : target + interval;
  const elapsed = lastFrame ? Math.min(300, now - lastFrame) : 0;
  phase += elapsed * (live ? 0.00045 : 0.00042);
  lastFrame = now;
  drawWave(reduced.matches ? 0 : phase);
  if (dirty || now - lastSparkles >= 360) {
    lastSparkles = now;
    drawSparkles(phase);
  }
  dirty = false;
  // Avoid waking on every display refresh between updates, particularly
  // on high-refresh-rate gaming monitors.
  if (live || !reduced.matches) schedule();
}
function schedule() {
  if (!frame && !paused()) frame = requestAnimationFrame(draw);
}
function blink() {
  if (!paused() && !reduced.matches) {
    character.classList.add('blink');
    setTimeout(() => character.classList.remove('blink'), 140);
    blinkTimer = setTimeout(blink, 2900 + Math.random() * 4700);
  }
}
let needsResize = true;
function resizeIfNeeded() {
  if (needsResize) {
    needsResize = false;
    resize();
  }
}
function invalidate() {
  needsResize = true;
  schedule();
}
function resume() {
  cancelAnimationFrame(frame);
  frame = 0;
  clearTimeout(blinkTimer);
  lastFrame = 0;
  target = 0;
  dirty = true;
  if (paused()) return;
  if (!reduced.matches) blinkTimer = setTimeout(blink, 3400);
  invalidate();
}
const reactionPoses = ['alert', 'tilt', 'squint', 'slowBlink', 'amused'];
let reactionTimer;
export function react(pose) {
  if (!reactionPoses.includes(pose)) return;
  for (const p of reactionPoses) character.classList.remove('react-' + p);
  void character.offsetWidth;
  character.classList.add('react-' + pose);
  clearTimeout(reactionTimer);
  reactionTimer = setTimeout(() => character.classList.remove('react-' + pose), 2600);
}

gpu = createWave(wave, fallback);
if (!gpu && !lines) lines = wave.getContext('2d');
new ResizeObserver(invalidate).observe(character);
window.addEventListener('resize', invalidate);
window.addEventListener('scroll', invalidate, { passive: true });
document.fonts.ready.then(invalidate);
new MutationObserver(resume).observe(drawer, { attributes: true, attributeFilter: ['open'] });
document.addEventListener('visibilitychange', resume);
reduced.addEventListener('change', resume);
resume();
