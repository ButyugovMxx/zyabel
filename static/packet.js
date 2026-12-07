"use strict";

const game = document.querySelector("#packet-game");
const station = JSON.parse(game.dataset.station);
const rows = [...game.querySelectorAll(".lane")];
const catchButton = game.querySelector("#catch-packet");
const replayButton = game.querySelector("#replay");
const status = game.querySelector("#packet-status");
const counter = game.querySelector("#packet-count");
const totalScore = game.querySelector("#total-score");
const record = game.querySelector("#record-score");
const keyboardHint = game.querySelector("#key-hint");
const messageTitle = game.querySelector("#message-title");
const messageLines = [...game.querySelectorAll("#message-lines p")];
const placeholders = messageLines.map((line) => line.cloneNode(true));
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const channels = rows.map((row, index) => {
  const offset = (Number.parseInt(station.signature[index], 16) - 7.5) * .0035;
  const target = Number.parseFloat(row.style.getPropertyValue("--target")) / 100 + offset;
  const width = [.23, .21, .19][index];
  row.style.setProperty("--target", target * 100 + "%");
  row.style.setProperty("--zone", width * 100 + "%");
  return {
    row, target, width,
    time: [2170, 1920, 1670][index],
    title: row.querySelector("strong").textContent,
    track: row.querySelector(".track"),
    score: row.querySelector(".lane-score"),
  };
});

const dispatches = [
  [
    "Привет, " + station.name + "!",
    "Прогноз из Петербурга: местами дождь.",
    "Пакет, к счастью, успел проскочить.",
  ],
  [
    station.name + ", сигнал принят.",
    "Linux прочитал, Android проверил погоду, RISC-V доставил.",
    "Привет из Петербурга! — Максим",
  ],
  [
    station.name + ", на связи Максим.",
    "Три пакета долетели через все мои проекты.",
    "Неву перелетели. Это было сложнее всего.",
  ],
];
const dispatch = dispatches[Number.parseInt(station.signature.slice(-2), 16) % dispatches.length];
const recordKey = "zyabel-packet-record-" + station.signature;
game.querySelector("#callsign").textContent = "Позывной ZYB-" + station.signature.slice(0, 8).toUpperCase();

let index = 0;
let misses = 0;
let phase = "idle";
let startedAt = 0;
let hiddenAt = null;
let frame = 0;
let scores = [];

function feedback(message, tone = "") {
  status.textContent = message;
  status.dataset.tone = tone;
}

function timing(channel, now) {
  const slowdown = 1 + Math.min(misses, 4) * .17;
  const duration = channel.time * slowdown * (reducedMotion.matches ? 1.65 : 1);
  const position = ((Math.max(0, now - startedAt) / duration) + .075) % 1;
  const distance = Math.abs(position - channel.target);
  return { position, distance, hit: distance <= channel.width / 2 };
}

function draw(channel, sample, ready) {
  channel.row.style.setProperty("--position", sample.position * 100 + "%");
  channel.row.classList.toggle("in-zone", ready && sample.hit);
  catchButton.classList.toggle("ready", ready && sample.hit);
}

function fly(now) {
  if (phase !== "flight") return;
  const channel = channels[index];
  draw(channel, timing(channel, now), true);
  frame = requestAnimationFrame(fly);
}

function synchronizeControls() {
  catchButton.disabled = phase !== "flight";
  catchButton.hidden = phase === "done";
  replayButton.hidden = phase !== "done";
  keyboardHint.hidden = phase === "done";
  channels.forEach((channel, number) => {
    channel.track.disabled = phase !== "flight" || number !== index;
  });
}

function startFlight(message) {
  const channel = channels[index];
  phase = "flight";
  startedAt = performance.now();
  hiddenAt = document.hidden ? startedAt : null;
  channel.row.classList.add("active");
  channel.row.classList.remove("lost");
  if (message) feedback(message);
  synchronizeControls();
  draw(channel, timing(channel, startedAt), true);
  frame = requestAnimationFrame(fly);
}

function reportScore() {
  const average = Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
  counter.textContent = scores.length + " / " + channels.length;
  counter.setAttribute("aria-label", "Поймано пакетов: " + scores.length + " из " + channels.length);
  totalScore.textContent = "Точность " + average + "%";
  return average;
}

function finish() {
  phase = "done";
  synchronizeControls();
  game.querySelector("#connection-text").textContent = "Связь установлена";
  messageTitle.textContent = "Сигнал принят";
  feedback("Сообщение собрано.", "hit");

  const average = reportScore();
  let best = average;
  try {
    best = Math.max(Number(localStorage.getItem(recordKey)) || 0, average);
    localStorage.setItem(recordKey, String(best));
  } catch {
    // The game remains playable when browser storage is unavailable.
  }
  record.textContent = "Рекорд " + best + "%";
  record.hidden = false;
  messageTitle.focus({ preventScroll: true });
}

function attempt() {
  if (phase !== "flight") return;
  const channel = channels[index];
  const sample = timing(channel, hiddenAt ?? performance.now());
  phase = "feedback";
  cancelAnimationFrame(frame);
  draw(channel, sample, false);
  synchronizeControls();

  if (!sample.hit) {
    misses += 1;
    channel.row.classList.add("lost");
    const direction = sample.position < channel.target ? "Чуть рано." : "Чуть поздно.";
    feedback(direction + " Попробуй ещё раз.", "miss");
    setTimeout(() => startFlight(), 480);
    return;
  }

  const precision = Math.round(100 - sample.distance * 30 / (channel.width / 2));
  scores.push(precision);
  channel.row.classList.remove("active");
  channel.row.classList.add("caught");
  channel.score.textContent = precision + "%";
  channel.score.setAttribute("aria-label", "Точность на линии " + precision + "%");
  messageLines[index].textContent = dispatch[index];
  messageLines[index].classList.add("revealed");
  reportScore();
  feedback(precision >= 94 ? "Точно в центр!" : "Пакет пойман.", "hit");

  if (scores.length === channels.length) {
    setTimeout(finish, 340);
    return;
  }
  index += 1;
  misses = 0;
  setTimeout(() => startFlight("Следующая линия — " + channels[index].title + "."), 470);
}

function reset() {
  index = 0;
  misses = 0;
  scores = [];
  messageTitle.textContent = "Входящее сообщение";
  game.querySelector("#connection-text").textContent = station.demo ? "Демосвязь" : "На связи";
  record.hidden = true;
  totalScore.textContent = "Точность —";
  counter.textContent = "0 / " + channels.length;
  counter.setAttribute("aria-label", "Поймано пакетов: 0 из " + channels.length);
  channels.forEach((channel, number) => {
    channel.row.classList.remove("active", "caught", "lost", "in-zone");
    channel.score.textContent = "—";
    channel.score.setAttribute("aria-label", "Пакет ещё не пойман");
    messageLines[number].classList.remove("revealed");
    messageLines[number].replaceChildren(...placeholders[number].cloneNode(true).childNodes);
  });
  startFlight("Линия Linux готова к приёму.");
}

catchButton.addEventListener("click", attempt);
channels.forEach(({ track }) => track.addEventListener("click", attempt));
replayButton.addEventListener("click", () => {
  reset();
  catchButton.focus({ preventScroll: true });
});

document.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
      phase === "done" || event.target.closest("button:not(#catch-packet), a, input, textarea, select")) return;
  event.preventDefault();
  attempt();
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    hiddenAt = performance.now();
  } else if (hiddenAt !== null) {
    startedAt += performance.now() - hiddenAt;
    hiddenAt = null;
  }
});

reset();
