"use strict";

const board = document.querySelector("#arcade-board");
const field = document.querySelector("#arcade-field");
const dropZone = document.querySelector("#arcade-drop-zone");
const basketRow = document.querySelector("#arcade-baskets");
const baskets = [...basketRow.querySelectorAll("button")];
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
const heldDirections = new Map();
const horizontalKeys = new Map([["ArrowLeft", -1], ["ArrowRight", 1]]);

let phase = "idle";
let phaseStart = 0;
let phaseDuration = 1;
let frame = 0;
let pausedAt = null;
let order = baskets.map((_, route) => route);
let position = .5;
let targetPosition = .5;
let halfWidth = 0;
let basketBounds = [];
let aimedRoute;
let lastMotion = 0;
let drop;
let landing;
let deck = [];
let term;
let score = 0;
let misses = 0;
let streak = 0;
let bestStreak = 0;
let wave = 1;
let speed = 0;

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

function measureLayout() {
  const zone = dropZone.getBoundingClientRect();
  if (!zone.width) return;
  if (!packet.hidden) halfWidth = packet.offsetWidth / (2 * zone.width);
  basketBounds = baskets.map((basket) => {
    const bounds = basket.getBoundingClientRect();
    const left = (bounds.left - zone.left) / zone.width;
    const right = (bounds.right - zone.left) / zone.width;
    return { left, right, center: (left + right) / 2 };
  });
}

function basketAt(x) {
  // A card can touch two rims. The basket beneath more of the card catches it.
  let bestOverlap = 0;
  let destination;
  basketBounds.forEach(({ left, right }, route) => {
    const overlap = Math.min(x + halfWidth, right) - Math.max(x - halfWidth, left);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      destination = route;
    }
  });
  return destination;
}

function highlightBasket(route) {
  if (aimedRoute === route) return false;
  baskets[aimedRoute]?.removeAttribute("data-aimed");
  baskets[route]?.setAttribute("data-aimed", "");
  aimedRoute = route;
  return true;
}

function steer(now) {
  const seconds = Math.min(.05, Math.max(0, (now - lastMotion) / 1000));
  lastMotion = now;
  let direction = 0;
  heldDirections.forEach((value) => { direction += value; });
  targetPosition = Math.max(halfWidth, Math.min(1 - halfWidth, targetPosition + Math.sign(direction) * .9 * seconds));
  position += (targetPosition - position) * (1 - Math.exp(-23 * seconds));
  position = Math.max(halfWidth, Math.min(1 - halfWidth, position));
  const route = basketAt(position);
  if (highlightBasket(route) && route !== undefined) {
    announcement.textContent = "Под карточкой " + channels[route].title.toLowerCase() + " уровень.";
  }
}

function clearArrival() {
  baskets.forEach((basket) => { delete basket.dataset.arrival; });
}

function renderFall(progress, sink = 0) {
  packet.style.setProperty("--x", position * 100 + "%");
  packet.style.setProperty("--fall", progress * 100 + "%");
  packet.style.setProperty("--sink", sink * 30 + "px");
  packet.style.opacity = String(1 - sink * sink);
  meter.style.transform = "scaleX(" + (1 - progress) + ")";
}

function spawn(now) {
  term = deck.pop();
  clearArrival();
  packet.textContent = term.name;
  packet.hidden = false;
  position = targetPosition = .5;
  lastMotion = now;
  measureLayout();
  renderFall(0);
  const route = basketAt(position);
  highlightBasket(route);
  announcement.textContent = term.name + (route === undefined ? "." : ". Под карточкой " + channels[route].title.toLowerCase() + " уровень.");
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

function beginLanding(now) {
  const route = basketAt(position);
  const bounds = basketBounds[route];
  // A card that clips a rim slides inside before it disappears behind the basket.
  const to = bounds ? Math.max(bounds.left + halfWidth, Math.min(bounds.right - halfWidth, position)) : position;
  landing = { route, from: position, to };
  highlightBasket(undefined);
  renderFall(1);
  if (reduceMotion.matches) {
    finishLanding(now);
    return;
  }
  setPhase("landing", now, 180);
}

function finishLanding(now) {
  const destination = landing.route;
  const hit = destination === term.route;
  const correct = channels[term.route];
  packet.hidden = true;
  if (destination !== undefined) baskets[destination].dataset.arrival = hit ? "hit" : "miss";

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
    steer(now);
    renderFall(progress);
    if (progress === 1) beginLanding(now);
  } else if (phase === "dropping") {
    position = drop.from + (drop.to - drop.from) * (1 - (1 - progress) ** 3);
    renderFall(drop.height + (1 - drop.height) * progress ** 1.35);
    if (progress === 1) beginLanding(now);
  } else if (phase === "landing") {
    position = landing.from + (landing.to - landing.from) * (1 - (1 - progress) ** 2);
    renderFall(1, progress);
    if (progress === 1) finishLanding(now);
  } else if (progress === 1) {
    if (phase === "feedback" && streak > 0 && streak % milestones.move === 0) moveBaskets(now);
    else if (phase === "encapsulation") nextWave(now);
    else continueWave(now);
  }
  frame = requestAnimationFrame(tick);
}

function dropPacket(route) {
  if (phase !== "falling" || pausedAt !== null) return;
  const now = performance.now();
  const height = Math.max(0, (now - phaseStart) / phaseDuration);
  steer(now);
  if (height >= 1) {
    beginLanding(now);
    return;
  }
  const to = basketBounds[route]?.center ?? position;
  if (reduceMotion.matches) {
    position = to;
    beginLanding(now);
    return;
  }
  drop = { from: position, to, height };
  setPhase("dropping", now, route === undefined ? 145 : 230);
}

function nudge(direction) {
  if (phase === "falling" && pausedAt === null) targetPosition += direction * .045;
}

function pressDirection(id, direction) {
  if (heldDirections.has(id)) return;
  heldDirections.set(id, direction);
  nudge(direction);
}

function setControls(enabled) {
  [...baskets, ...controls].forEach((button) => { button.disabled = !enabled; });
}

function start() {
  order = baskets.map((_, route) => route);
  basketRow.append(...baskets);
  heldDirections.clear();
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
  say("Удерживай ← или →, чтобы двигаться. ↓ ускоряет падение.");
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
  heldDirections.clear();
  highlightBasket(undefined);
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
  dropPacket(route);
}));

[[controls[0], -1], [controls[2], 1]].forEach(([button, direction]) => {
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    button.setPointerCapture(event.pointerId);
    pressDirection(event.pointerId, direction);
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((type) => {
    button.addEventListener(type, (event) => heldDirections.delete(event.pointerId));
  });
  button.addEventListener("click", (event) => {
    if (event.detail === 0) nudge(direction);
  });
});
controls[1].addEventListener("click", () => dropPacket());

board.addEventListener("keydown", (event) => {
  const direction = horizontalKeys.get(event.key);
  if ((!direction && event.key !== "ArrowDown") || phase === "idle" || phase === "done" ||
      event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  if (direction) pressDirection(event.key, direction);
  else if (!event.repeat) dropPacket();
});
document.addEventListener("keyup", (event) => heldDirections.delete(event.key));
window.addEventListener("blur", () => heldDirections.clear());

document.addEventListener("visibilitychange", () => {
  if (phase === "idle" || phase === "done") return;
  if (document.hidden) {
    pausedAt = performance.now();
    cancelAnimationFrame(frame);
    heldDirections.clear();
  } else if (pausedAt !== null) {
    lastMotion = performance.now();
    phaseStart += lastMotion - pausedAt;
    pausedAt = null;
    frame = requestAnimationFrame(tick);
  }
});

new ResizeObserver(measureLayout).observe(dropZone);
startButton.disabled = false;
