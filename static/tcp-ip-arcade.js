"use strict";

const board = document.querySelector("#arcade-board");
const field = document.querySelector("#arcade-field");
const basketRow = document.querySelector("#arcade-baskets");
const baskets = [...basketRow.querySelectorAll("button")];
const lanes = [...field.querySelectorAll(".arcade-lanes span")];
const controls = [...document.querySelectorAll("#arcade-controls button")];
const channels = JSON.parse(board.closest("main").dataset.channels);
const terms = channels.flatMap((channel, route) => channel.examples.map((example) => ({ ...example, route })));
const packet = document.querySelector("#arcade-packet");
const meter = document.querySelector("#arcade-meter-fill");
const startButton = document.querySelector("#arcade-start");
const scoreLabel = document.querySelector("#arcade-score");
const streakLabel = document.querySelector("#arcade-streak");
const waveLabel = document.querySelector("#arcade-wave");
const feedback = document.querySelector("#arcade-feedback");
const announcement = document.querySelector("#arcade-announcement");
const encapsulation = document.querySelector("#arcade-encapsulation");
const result = document.querySelector("#arcade-result");
const resultTitle = document.querySelector("#arcade-result-title");
const summary = document.querySelector("#arcade-summary");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const milestones = { move: 5, speed: 10 };

let phase = "idle";
let phaseStart = 0;
let phaseDuration = 1;
let frame = 0;
let pausedAt = null;
let order = baskets.map((_, route) => route);
let selected = 1;
let deck = [];
let term;
let score = 0;
let misses = 0;
let streak = 0;
let bestStreak = 0;
let wave = 1;
let speed = 0;
let dropFrom = 0;

function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }
  return shuffled;
}

function setPhase(next, now, duration = 1) {
  phase = next;
  phaseStart = now;
  phaseDuration = duration;
  board.dataset.phase = next;
}

function say(message, tone = "") {
  feedback.textContent = message;
  feedback.dataset.tone = tone;
}

function updateStats() {
  scoreLabel.textContent = score;
  streakLabel.textContent = streak;
  waveLabel.textContent = wave;
}

function selectLane(lane, announce = false) {
  selected = lane;
  packet.style.setProperty("--lane", lane);
  lanes.forEach((element, index) => {
    const active = lane === index;
    element.classList.toggle("is-active", active);
    baskets[order[index]].setAttribute("aria-pressed", String(active));
  });
  if (announce) announcement.textContent = channels[order[lane]].title + " уровень";
}

function clearArrival() {
  baskets.forEach((basket) => { delete basket.dataset.arrival; });
}

function renderFall(progress) {
  packet.style.setProperty("--fall", progress * 100 + "%");
  meter.style.transform = "scaleX(" + (1 - progress) + ")";
}

function spawn(now) {
  term = deck.pop();
  clearArrival();
  packet.textContent = term.name;
  packet.hidden = false;
  renderFall(0);
  announcement.textContent = term.name + ". Выбран " + channels[order[selected]].title.toLowerCase() + " уровень.";
  setPhase("falling", now, 2900 - speed * 420);
}

function continueWave(now) {
  if (deck.length) {
    spawn(now);
    return;
  }
  clearArrival();
  setPhase("encapsulation", now, 2500);
  encapsulation.hidden = false;
  say("Волна " + wave + " завершена. Сборка кадра Ethernet.", "event");
}

function nextWave(now) {
  encapsulation.hidden = true;
  wave += 1;
  deck = shuffle(terms);
  if (deck.at(-1) === term) deck.unshift(deck.pop());
  updateStats();
  say("Волна " + wave + " началась.", "event");
  spawn(now);
}

function moveBaskets(now) {
  clearArrival();
  const focusedBasket = baskets.find((basket) => basket === document.activeElement);
  const positions = baskets.map((basket) => basket.getBoundingClientRect().left);
  const shift = 1 + Math.floor(Math.random() * (order.length - 1));
  order = order.slice(shift).concat(order.slice(0, shift));
  basketRow.append(...order.map((route) => baskets[route]));
  focusedBasket?.focus({ preventScroll: true });
  selectLane(selected);
  setPhase("shuffle", now, 560);

  if (!reduceMotion.matches) {
    baskets.forEach((basket, route) => {
      const offset = positions[route] - basket.getBoundingClientRect().left;
      basket.animate([{ transform: `translateX(${offset}px)` }, { transform: "translateX(0)" }],
        { duration: 460, easing: "cubic-bezier(.2,.8,.25,1)" });
    });
  }

  const faster = streak % milestones.speed === 0 && speed < 4;
  if (faster) speed += 1;
  say(faster ? "Корзинки поменялись местами. Поток ускорился!" : "Корзинки поменялись местами.", "event");
}

function land(now) {
  const destination = order[selected];
  const hit = destination === term.route;
  const correct = channels[term.route];
  packet.hidden = true;
  renderFall(1);
  baskets[destination].dataset.arrival = hit ? "hit" : "miss";

  if (hit) {
    score += 1;
    streak += 1;
    bestStreak = Math.max(bestStreak, streak);
    say(term.name + " → " + correct.title.toLowerCase() + " уровень", "hit");
  } else {
    misses += 1;
    streak = 0;
    baskets[term.route].dataset.arrival = "correct";
    say(term.name + " → " + correct.title.toLowerCase() + " уровень. " + term.hint, "miss");
  }

  updateStats();
  setPhase("feedback", now, hit ? 260 : 1080);
}

function tick(now) {
  const progress = Math.min(1, Math.max(0, (now - phaseStart) / phaseDuration));
  if (phase === "falling") {
    renderFall(progress);
    if (progress === 1) land(now);
  } else if (phase === "dropping") {
    renderFall(dropFrom + (1 - dropFrom) * progress);
    if (progress === 1) land(now);
  } else if (progress === 1) {
    if (phase === "feedback" && streak > 0 && streak % milestones.move === 0) moveBaskets(now);
    else if (phase === "encapsulation") nextWave(now);
    else continueWave(now);
  }
  frame = requestAnimationFrame(tick);
}

function act(action, lane) {
  if (phase !== "falling" || pausedAt !== null) return;
  const now = performance.now();
  const progress = (now - phaseStart) / phaseDuration;
  if (progress >= 1) {
    land(now);
    return;
  }
  if (action === "left" || action === "right") {
    const offset = action === "left" ? -1 : 1;
    const next = Math.max(0, Math.min(order.length - 1, selected + offset));
    if (next !== selected) selectLane(next, true);
    return;
  }
  if (lane !== undefined) selectLane(lane);
  if (reduceMotion.matches) {
    land(now);
    return;
  }
  dropFrom = progress;
  setPhase("dropping", now, 130);
}

function setControls(enabled) {
  [...baskets, ...controls].forEach((button) => { button.disabled = !enabled; });
}

function start() {
  order = baskets.map((_, route) => route);
  basketRow.append(...baskets);
  selectLane(1);
  score = 0;
  misses = 0;
  streak = 0;
  bestStreak = 0;
  speed = 0;
  wave = 1;
  deck = shuffle(terms);
  result.hidden = true;
  setControls(true);
  updateStats();
  startButton.textContent = "Завершить";
  say("← → выбирают корзинку, ↓ сбрасывает термин. Можно нажать на саму корзинку.");
  field.focus({ preventScroll: true });
  if (matchMedia("(max-width: 700px)").matches) board.scrollIntoView({ block: "start" });
  const now = performance.now();
  spawn(now);
  if (document.hidden) pausedAt = now;
  else frame = requestAnimationFrame(tick);
}

function finish() {
  cancelAnimationFrame(frame);
  pausedAt = null;
  setPhase("done", performance.now());
  setControls(false);
  clearArrival();
  packet.hidden = true;
  encapsulation.hidden = true;
  announcement.textContent = "";
  meter.style.transform = "scaleX(0)";
  summary.textContent = "Поймано " + score + " · Ошибок " + misses + " · Лучшая серия " + bestStreak;
  say("Можно начать новую игру.");
  startButton.textContent = "Играть снова";
  result.hidden = false;
  resultTitle.focus({ preventScroll: true });
}

startButton.addEventListener("click", () => {
  if (phase === "idle" || phase === "done") start();
  else finish();
});

baskets.forEach((basket, route) => basket.addEventListener("click", () => {
  act("drop", order.indexOf(route));
}));

["left", "drop", "right"].forEach((action, index) => {
  controls[index].addEventListener("click", () => act(action));
});

const keyActions = new Map([["ArrowLeft", "left"], ["ArrowRight", "right"], ["ArrowDown", "drop"]]);
board.addEventListener("keydown", (event) => {
  const action = keyActions.get(event.key);
  if (!action || phase === "idle" || phase === "done" || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  if (action !== "drop" || !event.repeat) act(action);
});

document.addEventListener("visibilitychange", () => {
  if (phase === "idle" || phase === "done") return;
  if (document.hidden) {
    pausedAt = performance.now();
    cancelAnimationFrame(frame);
  } else if (pausedAt !== null) {
    phaseStart += performance.now() - pausedAt;
    pausedAt = null;
    frame = requestAnimationFrame(tick);
  }
});

startButton.disabled = false;
