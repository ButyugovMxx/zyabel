"use strict";

const game = document.querySelector("#router-game");
const channels = JSON.parse(game.dataset.channels);
const packetTimes = JSON.parse(game.dataset.packetTimes);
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
const attemptsLabel = document.querySelector("#router-attempts");
const resetLabel = document.querySelector("#router-reset");
const saveStatus = document.querySelector("#router-save-status");
const retrySave = document.querySelector("#router-retry-save");

const roundDuration = Number(game.dataset.roundMs);
const allowedErrors = Number(game.dataset.errorLimit);
const attemptLimit = Number(game.dataset.attemptLimit);
const onWire = 4200;
const onBranch = 480;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const routeButtons = [...document.querySelectorAll("[data-route]")];
const termsByName = new Map(channels.flatMap((channel, route) =>
  channel.examples.map((example) => [example.name, { route, title: example.name, hint: example.hint }])));
let attemptId;
let pendingId;
let starting = false;
let remaining;
let resetAt = 0;
let quotaLoading = false;
let quotaRefreshAfter = 0;
let quotaVersion = 0;
let answers = [];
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

function send(url, fields) {
  return fetch(url, {
    method: "POST",
    body: new URLSearchParams({ token: game.dataset.token, ...fields }),
    keepalive: true,
  });
}

function drawQuota() {
  if (remaining !== undefined) attemptsLabel.textContent = "Попытки " + remaining + " / " + attemptLimit;
  startButton.disabled = starting || (remaining === 0 && !pendingId);
  const seconds = Math.max(0, Math.ceil((resetAt - performance.now()) / 1000));
  const minutes = Math.floor(seconds / 60);
  resetLabel.textContent = seconds ? "До обновления " + minutes + ":" + String(seconds % 60).padStart(2, "0") : "";
}

function setQuota(budget) {
  quotaVersion += 1;
  remaining = budget.remaining;
  resetAt = budget.reset_ms ? performance.now() + budget.reset_ms : 0;
  drawQuota();
}

async function loadQuota() {
  if (quotaLoading) return;
  quotaLoading = true;
  const version = quotaVersion;
  try {
    const response = await fetch(game.dataset.quotaUrl);
    if (!response.ok) throw new Error("Quota unavailable");
    const budget = await response.json();
    if (!starting && version === quotaVersion) setQuota(budget);
  } catch {
    if (remaining === undefined) attemptsLabel.textContent = "Счётчик попыток недоступен";
    quotaRefreshAfter = performance.now() + 15000;
    drawQuota();
  } finally {
    quotaLoading = false;
  }
}

function newAttemptId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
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
  const score = delivered + " / " + packetTimes.length;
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
  if (next) incomingPacket.textContent = next.title;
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
    const delivery = flight.packet.title + " → " + destination.title;
    status(streak >= 3 ? "Серия ×" + streak + " · " + delivery : delivery, "hit");
  } else {
    errors += 1;
    streak = 0;
    const correction = flight.packet.title + " → " + source.title + ". " + flight.packet.hint;
    status(correction, "miss");
  }
  button.dataset.arrival = hit ? "hit" : "miss";
  setTimeout(() => { delete button.dataset.arrival; }, 455);
}

function advance(now) {
  if (phase !== "running") return;
  elapsed = Math.min(roundDuration, Math.max(0, now - started));
  if (elapsed >= packetTimes[termsByName.size - 1] && phaseLabel.textContent !== "Поток ускорился") {
    phaseLabel.textContent = "Поток ускорился";
  }

  while (packets[nextIndex] && packets[nextIndex].cutoff <= elapsed) {
    transit.push({ packet: packets[nextIndex], destination: selected });
    answers.push(selected);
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

async function start() {
  if (starting) return;
  starting = true;
  drawQuota();
  try {
    pendingId ||= newAttemptId();
    const response = await send(game.dataset.startUrl, { attempt_id: pendingId });
    if (response.status < 500 && !response.ok) pendingId = undefined;
    if (response.status === 401) {
      status("Сессия истекла. Обнови страницу и войди снова.", "miss");
      return;
    }
    if (response.status === 429) {
      setQuota(await response.json());
      status("Попытки закончились. Следующий раунд доступен после обновления.", "miss");
      return;
    }
    if (!response.ok) throw new Error("Start failed");
    const round = await response.json();
    pendingId = undefined;
    setQuota(round);
    play(round);
  } catch {
    status("Не удалось запустить раунд. Попробуй ещё раз.", "miss");
  } finally {
    starting = false;
    drawQuota();
  }
}

function play(round) {
  cancelAnimationFrame(frame);
  attemptId = round.id;
  packets = round.terms.map((term, index) => ({ ...termsByName.get(term), cutoff: packetTimes[index] }));
  answers = [];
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
  status("Выбирай уровень клавишами 1–4 или нажимай на карточки.");
  showIncoming();
  updateCounters();
  screen.focus({ preventScroll: true });
  if (matchMedia("(max-width: 700px)").matches) board.scrollIntoView({ block: "start" });
  started = performance.now();
  if (document.hidden) {
    pausedAt = started;
    phaseLabel.textContent = "Пауза";
  } else {
    frame = requestAnimationFrame(updateFrame);
  }
}

function finish(tooManyErrors = false) {
  phase = "done";
  board.dataset.phase = phase;
  phaseLabel.textContent = tooManyErrors ? "Лимит ошибок исчерпан" : "Время вышло";
  cancelAnimationFrame(frame);
  routeButtons.forEach((button) => { button.disabled = true; });
  showIncoming();

  resultTitle.textContent = tooManyErrors ? "Попытка прервана" : "Челлендж пройден";
  summary.textContent = "Доставлено " + delivered + ". Ошибок — " + errors + ". Лучшая серия — " + bestStreak + ".";
  breakdown.replaceChildren(...totals.map((line, index) => {
    const item = document.createElement("li");
    item.textContent = channels[index].title + " " + line.delivered + " / " + line.count;
    return item;
  }));
  saveStatus.hidden = true;
  retrySave.hidden = true;
  if (tooManyErrors) status(statusLine.textContent + " Лимит ошибок исчерпан.", "miss");
  else {
    status("Все пакеты обработаны.");
    saveResult(attemptId, answers);
  }
  result.hidden = false;
  resultTitle.focus({ preventScroll: true });
  result.scrollIntoView({ block: "nearest", behavior: reduceMotion.matches ? "auto" : "smooth" });
}

async function saveResult(id, choices) {
  if (id === attemptId) {
    retrySave.hidden = true;
    saveStatus.hidden = false;
    saveStatus.textContent = "Сохраняем результат…";
  }
  try {
    const response = await send(game.dataset.finishUrl.replace("ATTEMPT_ID", id), { answers: JSON.stringify(choices) });
    if (response.status === 409) {
      const { wait_ms } = await response.json();
      setTimeout(() => saveResult(id, choices), wait_ms + 100);
      return;
    }
    if (!response.ok) throw new Error("Save failed");
    const score = await response.json();
    if (id === attemptId) saveStatus.textContent = score.ranked ? "Результат учтён в рейтинге." : "Демораунд завершён.";
  } catch {
    if (id === attemptId) {
      saveStatus.textContent = "Не удалось сохранить результат.";
      retrySave.hidden = false;
    }
  }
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
    joint: box.width * (box.width < 450 ? .46 : .52),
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
    marker(start + (joint - start) * .30, y, "DNS", "#edf1e9");
    return;
  }
  if (phase === "done") return;

  for (const packet of packets.slice(nextIndex)) {
    const progress = 1 - (packet.cutoff - elapsed) / onWire;
    if (progress < 0) break;
    const label = packet === packets[nextIndex] ? packet.title : "";
    marker(start + (joint - start) * progress, y, label, "#edf1e9");
  }
  for (const flight of transit) {
    const progress = (elapsed - flight.packet.cutoff) / onBranch;
    const [x, routeY] = branchPoint(flight.destination, progress);
    marker(x, routeY, "", "#edf1e9");
  }
}

if (pen) {
  screen.dataset.ready = "true";
  loadQuota();
  setInterval(() => {
    const now = performance.now();
    if (!starting && resetAt && now >= Math.max(resetAt, quotaRefreshAfter)) loadQuota();
    drawQuota();
  }, 1000);
  startButton.addEventListener("click", start);
  retrySave.addEventListener("click", () => saveResult(attemptId, answers));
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
    if (!document.hidden && !starting) loadQuota();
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
