"use strict";

const root = document.querySelector("#station");
const map = document.querySelector("#map");
const canvas = document.querySelector("#network");
const context = canvas.getContext("2d");
const nodes = [...map.querySelectorAll("[data-node]")];
const buttons = nodes.filter((node) => node.tagName === "BUTTON");
const station = root.dataset.station ? JSON.parse(root.dataset.station) : null;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const signal = "#dcfc70";
const clues = {
  disk: "Этот узел отвечает за виртуальное блочное устройство в /dev. Куда отправим пакет?",
  weather: "Этот узел показывает прогноз погоды в мобильном приложении на Kotlin. Где он?",
  risc: "В этом узле библиотеку переносят на новую архитектуру процессора. Найдёте его?",
};
const nodeNames = { disk: "Linux", weather: "Android", risc: "RISC-V" };
const links = [
  ["source", "disk"], ["source", "weather"], ["source", "risc"],
  ["disk", "weather"], ["disk", "risc"], ["weather", "risc"],
  ["disk", "target"], ["weather", "target"], ["risc", "target"],
];
const traces = [
  [[.04, .20], [.20, .20], [.26, .12], [.56, .12]],
  [[.74, .10], [.82, .10], [.88, .18], [.96, .18]],
  [[.05, .80], [.19, .80], [.25, .89], [.50, .89]],
  [[.58, .92], [.66, .92], [.74, .81], [.95, .81]],
  [[.09, .64], [.18, .64], [.23, .72], [.30, .72]],
  [[.76, .68], [.81, .74], [.90, .74]],
];
let settled = ["source"];
let transit = null;

function wire(points, from, to) {
  const start = points[from];
  const end = points[to];
  const offset = (end[0] - start[0]) * .32;
  return [start, [start[0] + offset, start[1]], [end[0] - offset, end[1]], end];
}

function strokeLine(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], index) => {
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function dot(ctx, [x, y], radius, color) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function portion(points, progress) {
  const distances = points.slice(1).map(([x, y], index) =>
    Math.hypot(x - points[index][0], y - points[index][1]));
  let remaining = progress * distances.reduce((sum, distance) => sum + distance, 0);
  const partial = [points[0]];

  for (const [index, distance] of distances.entries()) {
    const next = points[index + 1];
    if (remaining < distance) {
      const current = points[index];
      const ratio = remaining / distance;
      partial.push([
        current[0] + (next[0] - current[0]) * ratio,
        current[1] + (next[1] - current[1]) * ratio,
      ]);
      break;
    }
    partial.push(next);
    remaining -= distance;
  }
  return partial;
}

function draw() {
  if (!context) return;
  const { top, left, width, height } = map.getBoundingClientRect();
  if (!width || !height) return;
  const scale = Math.min(devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);

  const points = Object.fromEntries(nodes.map((node) => {
    const box = node.getBoundingClientRect();
    return [node.dataset.node, [box.left - left + box.width / 2, box.top - top + box.height / 2]];
  }));

  context.lineWidth = 1;
  context.strokeStyle = "#a3c39c34";
  for (const trace of traces) {
    const path = trace.map(([x, y]) => [x * width, y * height]);
    strokeLine(context, path);
    dot(context, path.at(-1), 2.4, "#90aa8577");
  }

  context.strokeStyle = "#99ad7c60";
  context.setLineDash([4, 5]);
  links.forEach(([from, to]) => strokeLine(context, wire(points, from, to)));
  context.setLineDash([]);

  context.strokeStyle = signal;
  context.lineWidth = 2;
  for (const [index, to] of settled.slice(1).entries()) {
    strokeLine(context, wire(points, settled[index], to));
  }

  if (transit) {
    const path = portion(wire(points, transit.from, transit.to), transit.progress);
    context.save();
    context.shadowBlur = 17;
    context.shadowColor = transit.color;
    context.strokeStyle = transit.color;
    strokeLine(context, path);
    dot(context, path.at(-1), 5, transit.color);
    context.restore();
  }

  if (settled.at(-1) === "target") {
    const [x, y] = points.target;
    context.strokeStyle = "#dcfc7070";
    context.lineWidth = 1;
    for (const radius of [25, 32, 41]) {
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.stroke();
    }
  }
}

function fly(to, success, finished) {
  if (reduceMotion.matches) {
    finished();
    return;
  }

  const start = performance.now();
  const duration = success ? 620 : 500;
  transit = { from: settled.at(-1), to, progress: 0, color: success ? signal : "#ffaf97" };
  function frame(now) {
    const elapsed = Math.min(1, (now - start) / duration);
    transit.progress = success ? elapsed : Math.sin(elapsed * Math.PI) * .85;
    draw();
    if (elapsed < 1) {
      requestAnimationFrame(frame);
    } else {
      transit = null;
      finished();
    }
  }
  requestAnimationFrame(frame);
}

function drawPostcard(card, callsign, signature) {
  const ctx = card.getContext("2d");
  const width = card.width;
  const height = card.height;
  ctx.fillStyle = "#edebde";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#202a21";
  ctx.fillRect(34, 34, width - 68, 516);

  const positions = {
    source: [134, 345], disk: [348, 277], weather: [565, 420], risc: [800, 266], target: [1054, 345],
  };
  ctx.font = "22px monospace";
  ctx.fillStyle = "#bdc7a6";
  ctx.fillText("САНКТ-ПЕТЕРБУРГ  /  59.94° N · 30.31° E", 74, 96);
  ctx.font = "bold 84px system-ui, sans-serif";
  ctx.fillStyle = "#f3efe3";
  ctx.fillText("Сигнал принят.", 68, 192);
  ctx.font = "23px monospace";
  ctx.fillStyle = "#a2b197";
  ctx.fillText("ПЕРЕДАЧА", 76, 494);
  ctx.fillText("ПРИЁМ", 1015, 494);

  ctx.strokeStyle = "#a1b98965";
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 8]);
  links.forEach(([from, to]) => strokeLine(ctx, wire(positions, from, to)));
  ctx.setLineDash([]);
  ctx.lineWidth = 4;
  ctx.strokeStyle = signal;
  settled.slice(1).forEach((to, index) => strokeLine(ctx, wire(positions, settled[index], to)));
  settled.forEach((id) => {
    const point = positions[id];
    dot(ctx, point, id === "target" ? 22 : 14, signal);
    dot(ctx, point, id === "target" ? 12 : 6, "#202a21");
    if (nodeNames[id]) {
      ctx.font = "21px monospace";
      ctx.fillStyle = "#e9efd9";
      ctx.fillText(settled.indexOf(id) + " / " + nodeNames[id], point[0] - 33, point[1] + 42);
    }
  });

  ctx.fillStyle = "#202a21";
  ctx.font = "20px monospace";
  ctx.fillText("ПОЗЫВНОЙ", 69, 606);
  ctx.font = "bold 51px monospace";
  ctx.fillText(callsign, 66, 661);
  ctx.font = "23px system-ui, sans-serif";
  ctx.fillText("До встречи на линии!  /  Максим Бутюгов", 68, 714);
  [...signature].forEach((value, column) => {
    const bits = Number.parseInt(value, 16);
    for (let row = 0; row < 4; row += 1) {
      const color = bits & (1 << row) ? "#202a21" : "#c5c6b5";
      dot(ctx, [874 + column * 23, 602 + row * 26], 5, color);
    }
  });
  if (station.demo) {
    ctx.font = "17px monospace";
    ctx.fillStyle = "#a2b197";
    ctx.fillText("ДЕМОРЕЖИМ", 68, 232);
  }
  return card.toDataURL("image/png");
}

if (station) {
  const callSign = "ZYB-" + station.signature.slice(0, 8).toUpperCase();
  const order = Object.keys(clues)
    .map((id, index) => ({ id, rank: Number.parseInt(station.signature.slice(index * 4, index * 4 + 4), 16) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ id }) => id);
  const callsign = document.querySelector("#callsign");
  const step = document.querySelector("#step");
  const clue = document.querySelector("#clue");
  const mapState = document.querySelector("#map-state");
  const count = document.querySelector("#hop-count");
  const delivery = document.querySelector("#delivery");
  const title = document.querySelector("#delivery-title");
  const card = document.querySelector("#postcard");
  const download = document.querySelector("#download");
  let next = 0;
  let busy = false;

  function status(message, type = "") {
    mapState.textContent = message;
    mapState.className = type;
  }

  function update() {
    count.textContent = next + " / " + order.length;
    count.setAttribute("aria-label", "Пройдено узлов: " + next + " из " + order.length);
    nodes.forEach((node) => {
      const id = node.dataset.node;
      node.classList.toggle("visited", settled.includes(id));
      node.classList.toggle("current", settled.at(-1) === id);
    });
    buttons.forEach((button) => {
      const unavailable = busy || settled.includes(button.dataset.node) || next === order.length;
      button.setAttribute("aria-disabled", String(unavailable));
    });
    draw();
  }

  function showClue() {
    step.textContent = "Переход " + (next + 1) + " / " + order.length;
    clue.textContent = clues[order[next]];
  }

  function deliver() {
    step.textContent = "Доставка";
    clue.textContent = "Все три узла пройдены. Пакет идёт в пункт приёма.";
    status("Пакет на пути в пункт приёма");
    fly("target", true, () => {
      settled.push("target");
      busy = false;
      status("● Пакет доставлен", "success");
      clue.textContent = "Пункт приёма подтвердил доставку.";
      update();
      download.href = drawPostcard(card, callSign, station.signature);
      download.download = callSign + ".png";
      delivery.hidden = false;
      title.focus({ preventScroll: true });
      delivery.scrollIntoView({ block: "nearest", behavior: reduceMotion.matches ? "auto" : "smooth" });
    });
  }

  function choose(button) {
    if (button.getAttribute("aria-disabled") === "true") return;
    const id = button.dataset.node;
    const correct = id === order[next];
    busy = true;
    buttons.forEach((node) => node.classList.remove("missed"));
    status("Пакет в пути…");
    update();
    fly(id, correct, () => {
      if (correct) {
        settled.push(id);
        next += 1;
        if (next === order.length) {
          update();
          deliver();
          return;
        }
        showClue();
        status(nodeNames[id] + " · узел пройден", "success");
      } else {
        button.classList.add("missed");
        status(nodeNames[id] + " · пакет вернулся, выберите другой узел", "error");
      }
      busy = false;
      update();
    });
  }

  function reset() {
    settled = ["source"];
    next = 0;
    busy = false;
    delivery.hidden = true;
    buttons.forEach((button) => button.classList.remove("missed"));
    status("Выберите узел по подсказке");
    showClue();
    update();
  }

  callsign.textContent = callSign;
  buttons.forEach((button) => {
    button.disabled = false;
    button.addEventListener("click", () => choose(button));
  });
  document.querySelector("#replay").addEventListener("click", () => {
    reset();
    buttons[0].focus();
  });
  reset();
}

new ResizeObserver(draw).observe(map);
