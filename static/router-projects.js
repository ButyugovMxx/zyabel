"use strict";

const game = document.querySelector("#router-game");
const station = JSON.parse(game.dataset.station);
const channels = JSON.parse(game.dataset.channels);
const tcpMode = game.dataset.mode === "tcp-ip";
const board = document.querySelector("#router-board");
const screen = document.querySelector("#router-screen");
const canvas = document.querySelector("#router-network");
const pen = canvas.getContext("2d");
const startButton = document.querySelector("#router-start");
const statusLine = document.querySelector("#router-status");
const phaseLabel = document.querySelector("#router-phase");
const timeLabel = document.querySelector("#router-time");
const timeBar = document.querySelector("#router-time-bar");
const scoreLabel = document.querySelector("#router-score");
const errorsLabel = document.querySelector("#router-errors");
const incoming = document.querySelector("#incoming");
const incomingPacket = document.querySelector("#incoming-packet");
const result = document.querySelector("#router-result");
const resultTitle = document.querySelector("#router-result-title");
const summary = document.querySelector("#router-summary");
const breakdown = document.querySelector("#router-breakdown");

const roundDuration = 30000;
const fastFrom = 18000;
const goal = tcpMode ? 9 : 15;
const allowedErrors = 3;
const onWire = tcpMode ? 4200 : 3050;
const onBranch = 480;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const routeButtons = [...document.querySelectorAll("[data-route]")];
const tcpTerms = tcpMode ? channels.flatMap((channel, route) =>
  channel.examples.map((example) => ({ route, example }))) : [];
const recordKey = "zyabel-router-record-" + station.signature + (tcpMode ? "-tcp-ip-" + tcpTerms.length : "");
let seed = Number.parseInt(station.signature.slice(0, 8), 16) || 1;
let packets = [];
let transit = [];
let totals = [];
let nextIndex = 0;
let selected = 0;
let delivered = 0;
let errors = 0;
let streak = 0;
let bestStreak = 0;
let started = 0;
let pausedAt = null;
let elapsed = 0;
let frame = 0;
let phase = "idle";
let geometry = null;

function random() {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) / 4294967296;
}

function shuffle(deck) {
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [deck[index], deck[swap]] = [deck[swap], deck[index]];
  }
  return deck;
}

function schedule() {
  if (tcpMode) {
    return shuffle([...tcpTerms]).map(({ route, example }, index) => ({
      route, cutoff: 2750 + index * 2400, title: example.name, hint: example.hint,
    }));
  }
  const planned = [];
  let deck = [];
  let cutoff = 1900;
  while (cutoff + onBranch < roundDuration) {
    if (!deck.length) {
      deck = shuffle(channels.map((_, route) => route));
    }
    const route = deck.pop();
    const examples = channels[route].examples;
    planned.push({ route, cutoff, title: examples[Math.floor(random() * examples.length)].name });
    const interval = cutoff < 8000 ? 2000 : cutoff < fastFrom ? 1650 : 1280;
    cutoff += interval;
  }
  return planned;
}

function status(message, tone = "") {
  statusLine.textContent = message;
  statusLine.dataset.tone = tone;
}

function choose(route) {
  selected = route;
  routeButtons.forEach((button, index) => {
    button.setAttribute("aria-pressed", String(route === index));
  });
  paint();
}

function updateCounters() {
  const time = Math.ceil((roundDuration - elapsed) / 1000) + " с";
  const score = String(delivered);
  const mistakes = errors + " / " + allowedErrors;
  if (timeLabel.textContent !== time) timeLabel.textContent = time;
  if (scoreLabel.textContent !== score) scoreLabel.textContent = score;
  if (errorsLabel.textContent !== mistakes) errorsLabel.textContent = mistakes;
  errorsLabel.classList.toggle("limit", errors >= allowedErrors);
  timeBar.style.transform = "scaleX(" + (1 - elapsed / roundDuration) + ")";
  timeBar.classList.toggle("low", roundDuration - elapsed <= 8000);
}

function showIncoming() {
  const next = packets[nextIndex];
  incoming.hidden = !next || phase !== "running";
  if (next) {
    const channel = channels[next.route];
    incomingPacket.textContent = tcpMode ? next.title : channel.symbol + " · " + next.title;
    incomingPacket.style.color = tcpMode ? "" : channel.color;
    incomingPacket.setAttribute("aria-label", tcpMode ? next.title : next.title + ", " + channel.title);
  }
}

function updateArrival(flight) {
  const hit = flight.destination === flight.packet.route;
  const source = channels[flight.packet.route];
  const destination = channels[flight.destination];
  const button = routeButtons[flight.destination];

  totals[flight.packet.route].count += 1;
  if (hit) {
    totals[flight.packet.route].delivered += 1;
    delivered += 1;
    streak += 1;
    bestStreak = Math.max(bestStreak, streak);
    const delivery = tcpMode ? flight.packet.title + " → " + destination.title
      : streak >= 3 ? "пакет доставлен" : destination.title + " принял пакет";
    status(streak >= 3 ? "Серия ×" + streak + " · " + delivery : delivery, "hit");
  } else {
    errors += 1;
    streak = 0;
    const correction = tcpMode ? flight.packet.title + " → " + source.title + ". " + flight.packet.hint
      : "Пакет ушёл в " + destination.title + ". Нужен узел " + source.title + ".";
    status(correction, "miss");
  }
  button.dataset.arrival = hit ? "hit" : "miss";
  setTimeout(() => { delete button.dataset.arrival; }, 455);
}

function advance(now) {
  if (phase !== "running") return;
  elapsed = Math.min(roundDuration, Math.max(0, now - started));
  if (!tcpMode && elapsed >= fastFrom && phaseLabel.textContent !== "Поток ускорился") {
    phaseLabel.textContent = "Поток ускорился";
  }

  while (packets[nextIndex] && packets[nextIndex].cutoff <= elapsed) {
    transit.push({ packet: packets[nextIndex], destination: selected });
    nextIndex += 1;
    showIncoming();
  }
  while (transit[0] && transit[0].packet.cutoff + onBranch <= elapsed) {
    updateArrival(transit.shift());
    if (errors > allowedErrors) {
      updateCounters();
      finish(true);
      return;
    }
  }
  updateCounters();
  if (elapsed === roundDuration) finish();
}

function updateFrame(now) {
  if (phase !== "running" || pausedAt !== null) return;
  advance(now);
  paint();
  if (phase === "running") frame = requestAnimationFrame(updateFrame);
}

function start() {
  cancelAnimationFrame(frame);
  packets = schedule();
  transit = [];
  totals = channels.map(() => ({ count: 0, delivered: 0 }));
  nextIndex = 0;
  delivered = 0;
  errors = 0;
  streak = 0;
  bestStreak = 0;
  elapsed = 0;
  pausedAt = null;
  phase = "running";
  board.dataset.phase = phase;
  phaseLabel.textContent = "Поток открыт";
  result.hidden = true;
  startButton.textContent = "Заново";
  routeButtons.forEach((button) => {
    button.disabled = false;
    delete button.dataset.arrival;
  });
  choose(0);
  status(tcpMode ? "Выбирай уровень клавишами 1–4 или нажимай на карточки."
    : "Переключай узел клавишами 1, 2, 3 или нажимай на карточки.");
  showIncoming();
  updateCounters();
  screen.focus({ preventScroll: true });
  if (tcpMode && matchMedia("(max-width: 700px)").matches) board.scrollIntoView({ block: "start" });
  started = performance.now();
  frame = requestAnimationFrame(updateFrame);
}

function finish(tooManyErrors = false) {
  phase = "done";
  board.dataset.phase = phase;
  phaseLabel.textContent = tooManyErrors ? "Лимит ошибок исчерпан" : "Время вышло";
  cancelAnimationFrame(frame);
  routeButtons.forEach((button) => { button.disabled = true; });
  showIncoming();

  let record = null;
  if (!tooManyErrors) {
    record = delivered;
    try {
      record = Math.max(Number(localStorage.getItem(recordKey)) || 0, delivered);
      localStorage.setItem(recordKey, String(record));
    } catch {
      // The score is still shown if storage is disabled.
    }
  }
  resultTitle.textContent = tooManyErrors ? "Попытка прервана" : delivered >= goal ? "Челлендж пройден" : "Маршрут завершён";
  summary.textContent = "Доставлено " + delivered + ". Ошибок — " + errors + ". Лучшая серия — " + bestStreak + "." +
    (record === null ? "" : " Рекорд — " + record + ".");
  breakdown.replaceChildren(...totals.map((line, index) => {
    const item = document.createElement("li");
    item.textContent = channels[index].title + " " + line.delivered + " / " + line.count;
    return item;
  }));
  if (tooManyErrors) status((tcpMode ? statusLine.textContent + " " : "") + "Четыре ошибки. Нажми «Заново».", "miss");
  else status(delivered >= goal ? "Цель достигнута." : "Ещё одна попытка — новый поток пакетов.");
  result.hidden = false;
  resultTitle.focus({ preventScroll: true });
  result.scrollIntoView({ block: "nearest", behavior: reduceMotion.matches ? "auto" : "smooth" });
}

function resize() {
  const box = screen.getBoundingClientRect();
  const scale = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(box.width * scale);
  canvas.height = Math.round(box.height * scale);
  pen.setTransform(scale, 0, 0, scale, 0, 0);

  const first = routeButtons[0].getBoundingClientRect();
  geometry = {
    width: box.width,
    height: box.height,
    start: Math.max(20, box.width * .055),
    joint: box.width * (box.width < 450 ? (tcpMode ? .46 : .49) : .52),
    y: box.height * .5,
    end: first.left - box.left - 5,
    lanes: routeButtons.map((button) => {
      const bounds = button.getBoundingClientRect();
      return bounds.top - box.top + bounds.height * .5;
    }),
  };
  paint();
}

function branchPoint(index, amount) {
  const { joint, end, y, lanes } = geometry;
  const bend = amount * amount * (3 - 2 * amount);
  return [joint + (end - joint) * amount, y + (lanes[index] - y) * bend];
}

function branch(index, active) {
  const { joint, end, y, lanes } = geometry;
  const middle = (joint + end) / 2;
  pen.beginPath();
  pen.moveTo(joint, y);
  pen.bezierCurveTo(middle, y, middle, lanes[index], end, lanes[index]);
  pen.strokeStyle = active ? channels[index].color : "#738c7066";
  pen.lineWidth = active ? 2 : 1;
  pen.stroke();
}

function marker(x, y, text, color) {
  pen.font = "700 10px monospace";
  const width = text ? Math.max(38, pen.measureText(text).width + 13) : 17;
  const height = text ? 23 : 11;
  x = Math.max(x, width / 2 + 3);
  pen.beginPath();
  pen.roundRect(x - width / 2, y - height / 2, width, height, 4);
  pen.fillStyle = color;
  pen.shadowColor = color;
  pen.shadowBlur = text ? 7 : 12;
  pen.fill();
  pen.shadowBlur = 0;
  if (text) {
    pen.fillStyle = "#18241c";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillText(text, x, y);
  }
}

function paint() {
  if (!geometry) return;
  const { width, height, start, joint, y } = geometry;
  pen.clearRect(0, 0, width, height);
  pen.beginPath();
  pen.moveTo(start, y);
  pen.lineTo(joint, y);
  pen.strokeStyle = "#a9bf9692";
  pen.lineWidth = 2;
  pen.stroke();
  channels.forEach((_, index) => branch(index, index === selected));
  pen.beginPath();
  pen.arc(joint, y, 5, 0, Math.PI * 2);
  pen.fillStyle = channels[selected].color;
  pen.fill();

  if (phase === "idle") {
    marker(start + (joint - start) * .30, y, tcpMode ? "DNS" : channels[0].symbol,
      tcpMode ? "#edf1e9" : channels[0].color);
    return;
  }
  if (phase === "done") return;

  for (const packet of packets.slice(nextIndex)) {
    const progress = 1 - (packet.cutoff - elapsed) / onWire;
    if (progress < 0) break;
    const channel = channels[packet.route];
    marker(start + (joint - start) * progress, y, tcpMode ? packet.title : channel.symbol,
      tcpMode ? "#edf1e9" : channel.color);
  }
  for (const flight of transit) {
    const progress = (elapsed - flight.packet.cutoff) / onBranch;
    const [x, routeY] = branchPoint(flight.destination, progress);
    marker(x, routeY, "", tcpMode ? "#edf1e9" : channels[flight.packet.route].color);
  }
}

if (pen) {
  screen.dataset.ready = "true";
  startButton.disabled = false;
  startButton.addEventListener("click", start);
  routeButtons.forEach((button, route) => {
    button.addEventListener("click", () => {
      advance(performance.now());
      if (phase === "running") choose(route);
    });
  });

  document.addEventListener("keydown", (event) => {
    if (phase !== "running" || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.closest("input, textarea, select, [contenteditable]")) return;
    let route;
    if (/^[1-4]$/.test(event.key) && Number(event.key) <= channels.length) route = Number(event.key) - 1;
    else if (event.key === "ArrowUp") route = Math.max(0, selected - 1);
    else if (event.key === "ArrowDown") route = Math.min(channels.length - 1, selected + 1);
    else return;
    event.preventDefault();
    advance(performance.now());
    if (phase === "running") choose(route);
  });

  document.addEventListener("visibilitychange", () => {
    if (phase !== "running") return;
    if (document.hidden) {
      pausedAt = performance.now();
      cancelAnimationFrame(frame);
      phaseLabel.textContent = "Пауза";
    } else if (pausedAt !== null) {
      started += performance.now() - pausedAt;
      pausedAt = null;
      phaseLabel.textContent = "Поток открыт";
      frame = requestAnimationFrame(updateFrame);
    }
  });

  new ResizeObserver(resize).observe(screen);
  resize();
} else {
  status("В этом браузере не удалось запустить схему маршрутизации.");
}
