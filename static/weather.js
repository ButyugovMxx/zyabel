"use strict";

const exhibit = document.querySelector("#weather-exhibit");
const station = JSON.parse(exhibit.dataset.station);
const scene = document.querySelector("#scene");
const panorama = document.querySelector("#panorama");
const sky = document.querySelector("#sky");
const context = sky.getContext("2d");
const toolbar = document.querySelector("#controls");
const presets = [...document.querySelectorAll("[data-mode]")];
const pauseButton = document.querySelector("#pause");
const saveButton = document.querySelector("#save");
const saveStatus = document.querySelector("#save-status");
const modeLabel = document.querySelector("#mode-label");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

let seed = Number.parseInt(station.signature.slice(0, 8), 16) || 1;
function sample() {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) / 4294967296;
}

const hue = 139 + sample() * 77;
const auroraBeams = Array.from({ length: 3 }, (_, layer) => makeAuroraBeam(hue + layer * 24));
const droplets = Array.from({ length: 155 }, () => ({
  x: sample(), y: sample(), speed: .18 + sample() * .52, depth: sample(),
}));
const stars = Array.from({ length: 110 }, () => ({
  x: sample(), y: sample() * .49, size: .3 + sample() ** 3 * 1.65, phase: sample() * 7,
}));
const meteors = Array.from({ length: 10 }, (_, index) => ({
  x: sample() * .88, y: sample() * .30, phase: index * .48 + sample() * .25,
  speed: .16 + sample() * .14,
}));

const modes = {
  aurora: {
    label: "Северное сияние",
    filter: "brightness(.68) saturate(.86) contrast(1.13)",
    shade: "rgba(13, 16, 49, .31)",
    paint: drawAurora,
  },
  rain: {
    label: "Дождь вверх",
    filter: "brightness(.65) saturate(.68) contrast(1.12)",
    shade: "rgba(22, 38, 72, .37)",
    paint: drawRain,
  },
  stars: {
    label: "Звездопад",
    filter: "brightness(.58) saturate(.92) contrast(1.17)",
    shade: "rgba(15, 13, 58, .48)",
    paint: drawStars,
  },
};
const position = { x: .52, y: .27, power: 0 };
const target = { ...position };
let mode = "aurora";
let paused = reducedMotion.matches;
let time = 0;
let lastFrame = 0;
let nextFrame = 0;
let ripples = [];

function wrap(value, length = 1) {
  return ((value % length) + length) % length;
}

function attract(x, y) {
  const horizontal = x - position.x;
  const vertical = y - position.y;
  return Math.exp(-(horizontal * horizontal + vertical * vertical) * 23) * position.power;
}

function ribbon(x, layer) {
  const bend = Math.exp(-((x - position.x) ** 2) * 32) * position.power;
  const phase = time * .55 + layer * .85;
  return .34 - layer * .065 +
    Math.sin(x * 7 + phase) * .059 + Math.sin(x * 15 - phase) * .023 +
    bend * (position.y - .27) * .35;
}

function makeAuroraBeam(color) {
  const beam = document.createElement("canvas");
  beam.width = 24;
  beam.height = 144;
  const ctx = beam.getContext("2d");
  if (!ctx) return beam;
  const light = ctx.createLinearGradient(0, 0, 0, beam.height);
  light.addColorStop(0, "transparent");
  light.addColorStop(.24, "hsla(" + (color + 27) + ", 88%, 69%, .12)");
  light.addColorStop(.60, "hsla(" + color + ", 86%, 66%, .42)");
  light.addColorStop(.84, "hsla(" + color + ", 95%, 69%, .55)");
  light.addColorStop(1, "transparent");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, beam.width, beam.height);

  ctx.globalCompositeOperation = "destination-in";
  const edge = ctx.createLinearGradient(0, 0, beam.width, 0);
  edge.addColorStop(0, "transparent");
  edge.addColorStop(.5, "white");
  edge.addColorStop(1, "transparent");
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, beam.width, beam.height);
  return beam;
}

function drawAurora(ctx, width, height) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (let layer = 2; layer >= 0; layer -= 1) {
    for (let index = 1; index < 165; index += 1) {
      const x = index / 165;
      const end = ribbon(x, layer);
      const taper = Math.sin(Math.PI * x) ** .65;
      const flutter = .8 + Math.sin(index * 2.45 + time + layer) * .2;
      const length = (.135 + .08 * flutter + .055 * Math.sin(x * 10 + layer)) * taper;
      const beamWidth = width * (.012 + .008 * flutter);
      ctx.globalAlpha = taper * (.38 + .29 * flutter + .25 * attract(x, end));
      ctx.drawImage(auroraBeams[layer], x * width - beamWidth / 2,
        (end - length) * height, beamWidth, (length + .034 * taper) * height);
    }
  }

  ctx.globalAlpha = 1;
  const water = ctx.createLinearGradient(0, height * .77, 0, height);
  water.addColorStop(0, "transparent");
  water.addColorStop(.66, "hsla(" + hue + ", 70%, 53%, .12)");
  water.addColorStop(1, "transparent");
  ctx.fillStyle = water;
  ctx.fillRect(0, height * .77, width, height * .23);
  ctx.restore();
}

function drawRain(ctx, width, height) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const scale = width / 1120;
  for (const drop of droplets) {
    const y = wrap(drop.y - time * drop.speed);
    let x = wrap(drop.x + time * drop.speed * .087, 1.1) - .05;
    const influence = attract(x, y);
    x += (x - position.x) * influence * .3;
    const length = (.011 + drop.depth * .058) * height;
    ctx.beginPath();
    ctx.moveTo(x * width, y * height);
    ctx.lineTo(x * width - length * (.2 + influence * .8), y * height + length);
    ctx.lineWidth = Math.max(.5, (.55 + drop.depth * 1.3) * scale);
    ctx.strokeStyle = "rgba(168, 214, 253, " + (.16 + drop.depth * .54 + influence * .16) + ")";
    ctx.stroke();
  }

  ctx.lineWidth = Math.max(.5, scale);
  for (const drop of droplets.slice(0, 24)) {
    const progress = wrap(time * .62 + drop.y);
    const y = height * (.76 + drop.depth * .225);
    ctx.beginPath();
    ctx.ellipse(drop.x * width, y, (4 + 39 * progress) * scale, (1 + 6 * progress) * scale, 0, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(159, 207, 255, " + ((1 - progress) * .34) + ")";
    ctx.stroke();
  }
  ctx.restore();
}

function drawStars(ctx, width, height) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const scale = width / 1120;
  for (const star of stars) {
    const shine = .42 + Math.sin(time * 1.6 + star.phase) * .25;
    const glow = attract(star.x, star.y);
    ctx.beginPath();
    ctx.arc(star.x * width, star.y * height, Math.max(.42, star.size * scale * (1 + glow)), 0, Math.PI * 2);
    ctx.fillStyle = "rgba(246, 232, 255, " + (shine + glow * .3) + ")";
    ctx.fill();
  }

  for (const meteor of meteors) {
    const progress = wrap(time + meteor.phase, 4.8) / 1.26;
    if (progress > 1) continue;
    const x = meteor.x + progress * meteor.speed;
    const y = meteor.y + progress * .15;
    const glow = attract(x, y);
    const tipX = x * width;
    const tipY = (y + glow * (position.y - y) * .28) * height;
    const startX = tipX - width * .12;
    const startY = tipY - height * .09;
    const gradient = ctx.createLinearGradient(startX, startY, tipX, tipY);
    const shine = Math.sin(Math.PI * progress);
    gradient.addColorStop(0, "transparent");
    gradient.addColorStop(.67, "rgba(192, 154, 255, " + (shine * .44) + ")");
    gradient.addColorStop(1, "rgba(253, 232, 255, " + shine + ")");
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(tipX, tipY);
    ctx.strokeStyle = gradient;
    ctx.lineWidth = Math.max(.8, (1.1 + glow * 2) * scale);
    ctx.shadowColor = "#e5bdff";
    ctx.shadowBlur = 9 * scale;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

function paintScene(ctx, width, height) {
  const shade = ctx.createLinearGradient(0, 0, 0, height * .85);
  shade.addColorStop(0, modes[mode].shade);
  shade.addColorStop(.77, "transparent");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  modes[mode].paint(ctx, width, height);

  if (position.power > .01) {
    const x = position.x * width;
    const y = position.y * height;
    const light = ctx.createRadialGradient(x, y, 0, x, y, width * .18);
    light.addColorStop(0, "hsla(" + (mode === "aurora" ? hue : 215) + ", 90%, 78%, " + position.power * .29 + ")");
    light.addColorStop(1, "transparent");
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  for (const ripple of ripples) {
    const age = Math.max(0, time - ripple.start);
    ctx.beginPath();
    ctx.arc(ripple.x * width, ripple.y * height, (age * .11 + .009) * width, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(.6, width / 1140);
    ctx.strokeStyle = "rgba(239, 241, 255, " + Math.max(0, (.95 - age) * .64) + ")";
    ctx.stroke();
  }
}

function paintScreen() {
  if (!sky.width || !sky.height) return;
  context.clearRect(0, 0, sky.width, sky.height);
  paintScene(context, sky.width, sky.height);
}

function tick(now) {
  if (paused || document.hidden) {
    nextFrame = 0;
    lastFrame = 0;
    return;
  }
  if (!lastFrame || now - lastFrame >= 28) {
    time += lastFrame ? Math.min((now - lastFrame) / 1000, .08) : 0;
    lastFrame = now;
    position.x += (target.x - position.x) * .20;
    position.y += (target.y - position.y) * .20;
    position.power += (target.power - position.power) * .17;
    ripples = ripples.filter((ripple) => time - ripple.start < .95);
    paintScreen();
  }
  nextFrame = requestAnimationFrame(tick);
}

function startFrames() {
  if (!nextFrame && !paused && !document.hidden) nextFrame = requestAnimationFrame(tick);
}

function resize() {
  const scale = Math.min(devicePixelRatio || 1, 2, 1700 / scene.clientWidth);
  sky.width = Math.round(scene.clientWidth * scale);
  sky.height = Math.round(scene.clientHeight * scale);
  paintScreen();
}

function selectMode(next) {
  mode = next;
  presets.forEach((preset) => preset.setAttribute("aria-pressed", String(preset.dataset.mode === mode)));
  panorama.style.filter = modes[mode].filter;
  modeLabel.textContent = modes[mode].label;
  paintScreen();
}

function setPointer(x, y, power) {
  target.x = Math.min(.98, Math.max(.02, x));
  target.y = Math.min(.98, Math.max(.02, y));
  target.power = power;
  if (paused) {
    Object.assign(position, target);
    paintScreen();
  }
}

function handlePointer(event) {
  const box = scene.getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width;
  const y = (event.clientY - box.top) / box.height;
  setPointer(x, y, event.buttons || event.pointerType === "touch" ? 1 : .58);
  if (!paused && event.type === "pointerdown") {
    ripples.push({ x: target.x, y: target.y, start: time });
  }
}

function togglePause() {
  paused = !paused;
  pauseButton.textContent = paused ? "Продолжить" : "Пауза";
  if (paused) {
    cancelAnimationFrame(nextFrame);
    nextFrame = 0;
    lastFrame = 0;
    ripples = [];
    paintScreen();
  } else {
    startFrames();
  }
}

async function savePostcard() {
  saveButton.disabled = true;
  saveStatus.textContent = "";
  try {
    await panorama.decode();
    const card = document.createElement("canvas");
    card.width = 1600;
    card.height = 1004;
    const ctx = card.getContext("2d");
    ctx.fillStyle = "#f4eee0";
    ctx.fillRect(0, 0, card.width, card.height);
    ctx.save();
    ctx.translate(32, 32);
    ctx.filter = modes[mode].filter;
    ctx.drawImage(panorama, 0, 0, 1536, 864);
    ctx.filter = "none";
    paintScene(ctx, 1536, 864);
    ctx.restore();

    ctx.fillStyle = "#282533";
    ctx.font = "700 36px system-ui, sans-serif";
    ctx.fillText(modes[mode].label, 32, 952, 850);
    ctx.font = "21px system-ui, sans-serif";
    ctx.fillText("Санкт-Петербург · Нева", 34, 979, 740);
    ctx.textAlign = "right";
    ctx.font = "700 26px system-ui, sans-serif";
    ctx.fillText("Открытка для " + station.name, 1567, 949, 715);
    ctx.font = "19px monospace";
    ctx.fillText("ZYB-" + station.signature.slice(0, 8).toUpperCase(), 1567, 978);

    const blob = await new Promise((resolve) => card.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("PNG export failed");
    const link = document.createElement("a");
    const objectUrl = URL.createObjectURL(blob);
    link.href = objectUrl;
    link.download = "neva-" + mode + "-" + station.signature.slice(0, 8) + ".png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
    saveStatus.textContent = "PNG подготовлен";
  } catch {
    saveStatus.textContent = "Не удалось сохранить снимок. Попробуй ещё раз.";
  } finally {
    saveButton.disabled = false;
  }
}

if (context) {
  toolbar.hidden = false;
  pauseButton.textContent = paused ? "Продолжить" : "Пауза";
  scene.tabIndex = 0;
  scene.setAttribute("aria-label", "Панорама Невы. Стрелки перемещают область влияния на небо.");
  presets.forEach((preset) => preset.addEventListener("click", () => selectMode(preset.dataset.mode)));
  pauseButton.addEventListener("click", togglePause);
  saveButton.addEventListener("click", savePostcard);
  scene.addEventListener("pointermove", handlePointer);
  scene.addEventListener("pointerdown", handlePointer);
  for (const event of ["pointerleave", "pointercancel"]) {
    scene.addEventListener(event, () => { target.power = 0; });
  }
  scene.addEventListener("keydown", (event) => {
    const direction = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    }[event.key];
    if (!direction) return;
    event.preventDefault();
    setPointer(target.x + direction[0] * .06, target.y + direction[1] * .06, .85);
  });
  document.addEventListener("visibilitychange", startFrames);
  reducedMotion.addEventListener("change", (event) => {
    if (event.matches && !paused) togglePause();
  });
  new ResizeObserver(resize).observe(scene);
  resize();
  selectMode("aurora");
  startFrames();
}
