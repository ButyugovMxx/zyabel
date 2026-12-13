"use strict";

const board = document.querySelector("#arcade-board");
const field = document.querySelector("#arcade-field");
const dropZone = document.querySelector("#arcade-drop-zone");
const basketRow = document.querySelector("#arcade-baskets");
const baskets = [...basketRow.children];
const controls = [...document.querySelectorAll("#arcade-controls button")];
const config = board.closest("main").dataset;
const channels = JSON.parse(config.channels);
const discardRoute = channels.length;
const terms = channels.flatMap((channel, route) => channel.examples.map((example) => ({ ...example, route })));
const distractors = JSON.parse(config.distractors).map((name) => ({ name, route: discardRoute }));
const distractorSlots = JSON.parse(config.distractorSlots);
const termsByName = new Map([...terms, ...distractors].map((term) => [term.name, term]));
const packet = document.querySelector("#arcade-packet");
const meter = document.querySelector("#arcade-meter-fill");
const startButton = document.querySelector("#arcade-start");
const quotaLabel = document.querySelector("#arcade-quota");
const saveStatus = document.querySelector("#arcade-save-status");
const retrySave = document.querySelector("#arcade-retry-save");
const resultLink = document.querySelector("#arcade-result-link");
const scoreLabel = document.querySelector("#arcade-score");
const clockLabel = document.querySelector("#arcade-clock");
const errorsLabel = document.querySelector("#arcade-errors");
const waveLabel = document.querySelector("#arcade-wave");
const feedback = document.querySelector("#arcade-feedback");
const announcement = document.querySelector("#arcade-announcement");
const boost = document.querySelector("#arcade-boost");
const waveCue = document.querySelector("#arcade-wave-cue");
const result = document.querySelector("#arcade-result");
const resultTitle = document.querySelector("#arcade-result-title");
const summary = document.querySelector("#arcade-summary");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const cardsPerWave = [5, 6];
const lateWaveEffects = [
  { remaining: 10_000, effect: "final", label: "Финиш" },
  { remaining: 20_000, effect: "fire", label: "Огненная рамка" },
  { remaining: 30_000, effect: "heartbeat", label: "Пульс" },
];
const basketTravelMs = 470;
const startingFallMs = 2200;
const minimumFallMs = 760;
const heldDirections = new Map();
const horizontalKeys = new Map([["ArrowLeft", -1], ["ArrowRight", 1]]);
const roundMs = Number(config.roundMs);
const cardMinMs = Number(config.cardMinMs);
const attemptLimit = Number(config.attemptLimit);
const canPlayRanked = Boolean(config.startUrl);

let phase = "idle";
let phaseStart = 0;
let phaseDuration = 1;
let frame = 0;
let roundEndsAt = 0;
let waveCards = 0;
let lastWaveEffect;
let cardStartedAt = 0;
let basketsSettledAt = 0;
let boostUntil = 0;
let order = baskets.map((_, route) => route);
let position = .5;
let targetPosition = .5;
let halfWidth = 0;
let fieldLeft = 0;
let fieldRight = 1;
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
let rankedAttempt;
let pendingAttemptId;
let startingRanked = false;
let savingRanked = false;
let remaining;
let resetAt = 0;
let quotaLoading = false;
let quotaVersion = 0;
let quotaRetryAt = 0;

function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }
  return shuffled;
}

function practiceDeck() {
  const firstBatch = shuffle(terms);
  const secondBatch = shuffle(terms);
  if (secondBatch[0] === firstBatch.at(-1)) secondBatch.push(secondBatch.shift());
  const cards = firstBatch.concat(secondBatch);
  shuffle(distractors).forEach((term, index) => {
    const [first, last] = distractorSlots[index];
    cards.splice(first + Math.floor(Math.random() * (last - first + 1)), 0, term);
  });
  return cards.reverse();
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
  errorsLabel.textContent = misses;
  waveLabel.textContent = wave;
}

function renderClock(now) {
  const left = Math.max(0, Math.min(roundMs, roundEndsAt - now));
  const text = `${Math.ceil(left / 1000)} с`;
  if (clockLabel.textContent !== text) clockLabel.textContent = text;
  meter.style.transform = `scaleX(${left / roundMs})`;
  board.classList.toggle("arcade-urgent", phase !== "done" && left > 0 && left <= 10_000);
}

function measureLayout() {
  const zone = dropZone.getBoundingClientRect();
  if (!zone.width) return;
  const area = field.getBoundingClientRect();
  fieldLeft = (area.left - zone.left) / zone.width;
  fieldRight = (area.right - zone.left) / zone.width;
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

function settleBaskets() {
  if (!basketsSettledAt) return;
  basketsSettledAt = 0;
  baskets.forEach((basket) => basket.getAnimations().forEach((animation) => animation.cancel()));
  measureLayout();
}

function steer(now) {
  const seconds = Math.min(.05, Math.max(0, (now - lastMotion) / 1000));
  lastMotion = now;
  let direction = 0;
  heldDirections.forEach((value) => { direction += value; });
  const left = fieldLeft - halfWidth;
  const right = fieldRight + halfWidth;
  targetPosition = Math.max(left - .04, Math.min(right + .04, targetPosition + Math.sign(direction) * 1.06 * seconds));
  position += (targetPosition - position) * (1 - Math.exp(-23 * seconds));
  if (position <= left || position >= right) {
    resolveCard(discardRoute, now);
    return true;
  }
  const edge = position < .07 ? "left" : position > .93 ? "right" : undefined;
  if (edge !== field.dataset.exit) {
    if (edge) field.dataset.exit = edge;
    else delete field.dataset.exit;
  }
  if (now < basketsSettledAt) return;
  settleBaskets();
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
}

function fallDuration() {
  return Math.max(minimumFallMs, startingFallMs - (wave - 1) * 235);
}

function spawn(now) {
  if (!deck.length) {
    deck = shuffle(terms);
    if (deck.at(-1) === term) deck.unshift(deck.pop());
  }
  term = deck.pop();
  clearArrival();
  packet.textContent = term.name;
  packet.hidden = false;
  const spread = Math.min(.24, (wave - 1) * .055);
  position = targetPosition = .5 + (Math.random() * 2 - 1) * spread;
  lastMotion = cardStartedAt = now;
  measureLayout();
  renderFall(0);
  const route = now < basketsSettledAt ? undefined : basketAt(position);
  highlightBasket(route);
  announcement.textContent = term.name + (route === undefined ? "." : ". Под карточкой " + channels[route].title.toLowerCase() + " уровень.");
  setPhase("falling", now, fallDuration());
}

function moveBaskets(at, now) {
  const previousDuration = fallDuration();
  const activeEffect = lateWaveEffects.find(({ remaining }) => roundEndsAt - at <= remaining);
  const waveEffect = activeEffect === lastWaveEffect ? undefined : activeEffect;
  lastWaveEffect = activeEffect;
  if (waveEffect) board.dataset.pressure = waveEffect.effect;
  else delete board.dataset.pressure;
  wave += 1;
  waveCards = 0;
  updateStats();
  board.style.setProperty("--pace", Math.min(1, (wave - 1) / 7));
  const age = Math.max(0, now - at);
  const animate = !reduceMotion.matches && age < basketTravelMs;
  const positions = animate ? baskets.map((basket) => basket.getBoundingClientRect().left) : [];
  const shift = 1 + Math.floor(Math.random() * (order.length - 1));
  order = order.slice(shift).concat(order.slice(0, shift));
  basketRow.append(...order.map((route) => baskets[route]));
  highlightBasket(undefined);

  if (animate) {
    basketsSettledAt = at + basketTravelMs;
    const destinations = baskets.map((basket) => basket.getBoundingClientRect().left);
    const highPath = baskets[0].offsetHeight + 10;
    const highPathMovesLeft = shift >= order.length / 2;
    baskets.forEach((basket, route) => {
      const offset = positions[route] - destinations[route];
      const rise = (offset > 0) === highPathMovesLeft ? highPath : 9;
      const animation = basket.animate([
        { transform: `translateX(${offset}px)` },
        { transform: `translate(${offset * .45}px, ${-rise}px)` },
        { transform: "translate(0, 0)" },
      ], { duration: basketTravelMs, easing: "cubic-bezier(.2,.7,.25,1)" });
      animation.currentTime = age;
    });
  } else {
    basketsSettledAt = 0;
    measureLayout();
  }

  if (age >= 1050) return;
  if (!reduceMotion.matches) {
    const flames = boost.animate([
      { opacity: 0, transform: "translateY(26px)" },
      { opacity: .82, offset: .25 },
      { opacity: 0, transform: "translateY(-44px)" },
    ], { duration: 1050 });
    flames.currentTime = age;
  }
  const faster = fallDuration() < previousDuration;
  waveCue.textContent = `Волна ${wave} · ${waveEffect?.label ?? (faster ? "Ускорение" : "Перестановка")}`;
  waveCue.hidden = false;
  boostUntil = at + 1050;
  const detail = waveEffect?.label ?? (faster ? "Корзинки поменялись местами, поток ускорился" : "Корзинки поменялись местами");
  say(`Волна ${wave}. ${detail}.`, "event");
}

function beginLanding(now) {
  settleBaskets();
  const route = basketAt(position);
  const bounds = basketBounds[route];
  // A card that clips a rim slides inside before it disappears behind the basket.
  const to = bounds ? Math.max(bounds.left + halfWidth, Math.min(bounds.right - halfWidth, position)) : position;
  landing = { route, from: position, to };
  highlightBasket(undefined);
  delete field.dataset.exit;
  renderFall(1);
  setPhase("landing", now, 145);
}

function resolveCard(destination, now) {
  const hit = destination === term.route;
  const correct = channels[term.route];
  rankedAttempt?.answers.push(destination ?? -1);
  waveCards += 1;
  packet.hidden = true;
  highlightBasket(undefined);
  delete field.dataset.exit;
  if (baskets[destination]) baskets[destination].dataset.arrival = hit ? "hit" : "miss";

  if (hit) {
    score += 1;
    streak += 1;
    bestStreak = Math.max(bestStreak, streak);
    say(correct ? `${term.name} → ${correct.title.toLowerCase()} уровень` : `${term.name} убран за край.`, "hit");
  } else {
    misses += 1;
    streak = 0;
    if (correct) {
      baskets[term.route].dataset.arrival = "correct";
      say(`${term.name} → ${correct.title.toLowerCase()} уровень. ${term.hint}`, "miss");
    } else {
      say(`${term.name} — лишняя карточка. Уведи её за боковой край.`, "miss");
    }
  }

  updateStats();
  setPhase("feedback", now, Math.max(hit ? 135 : 650, cardStartedAt + cardMinMs - now));
}

function advance(now) {
  const until = Math.min(now, roundEndsAt);
  // Process completed falls even if the browser skipped frames or the tab was hidden.
  while (true) {
    const phaseEnd = phaseStart + phaseDuration;
    if (phaseEnd > until) break;
    if (phase === "falling" || phase === "dropping") {
      if (phase === "falling" && steer(phaseEnd)) continue;
      beginLanding(phaseEnd);
    } else if (phase === "landing") {
      resolveCard(landing.route, phaseEnd);
    } else {
      if (waveCards >= cardsPerWave[(wave - 1) % cardsPerWave.length]) moveBaskets(phaseEnd, now);
      spawn(phaseEnd);
    }
  }

  if (now >= roundEndsAt) {
    if (phase === "landing") resolveCard(landing.route, roundEndsAt);
    finish("time", roundEndsAt);
    return;
  }
  renderClock(now);
  if (boostUntil && now >= boostUntil) {
    waveCue.hidden = true;
    boostUntil = 0;
  }
  const progress = Math.min(1, Math.max(0, (now - phaseStart) / phaseDuration));
  if (phase === "falling") {
    if (!steer(now)) renderFall(progress);
  } else if (phase === "dropping") {
    renderFall(drop + (1 - drop) * progress ** 1.35);
  } else if (phase === "landing" && !reduceMotion.matches) {
    position = landing.from + (landing.to - landing.from) * (1 - (1 - progress) ** 2);
    renderFall(1, progress);
  }
}

function tick(now) {
  advance(now);
  if (phase !== "done") frame = requestAnimationFrame(tick);
}

function dropPacket() {
  if (phase !== "falling" || document.hidden) return;
  const now = performance.now();
  const card = cardStartedAt;
  advance(now);
  if (phase !== "falling" || cardStartedAt !== card) return;
  const height = Math.max(0, (now - phaseStart) / phaseDuration);
  drop = height;
  setPhase("dropping", now, Math.max(145, basketsSettledAt - now + 25));
}

function nudge(direction) {
  if (phase === "falling" && !document.hidden) targetPosition += direction * .045;
}

function pressDirection(id, direction) {
  if (heldDirections.has(id)) return;
  heldDirections.set(id, direction);
  nudge(direction);
}

function setControls(enabled) {
  controls.forEach((button) => { button.disabled = !enabled; });
}

function sendRanked(url, fields) {
  return fetch(url, {
    method: "POST",
    body: new URLSearchParams({ token: config.token, ...fields }),
    keepalive: true,
  });
}

function updateRankedControls() {
  if (!canPlayRanked) return;
  const active = phase !== "idle" && phase !== "done";
  const busy = startingRanked || savingRanked;
  startButton.disabled = busy || (!active && remaining === 0 && !pendingAttemptId);
  if (remaining === undefined) return;
  const seconds = Math.max(0, Math.ceil((resetAt - performance.now()) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const countdown = hours ? `${hours} ч ${minutes} мин` : `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
  quotaLabel.textContent = `Попытки ${remaining} / ${attemptLimit}` + (seconds ? ` · обновятся через ${countdown}` : "");
}

function setQuota(budget) {
  quotaVersion += 1;
  remaining = budget.remaining;
  resetAt = budget.reset_ms ? performance.now() + budget.reset_ms : 0;
  updateRankedControls();
}

async function loadQuota() {
  if (!canPlayRanked || quotaLoading || startingRanked) return;
  quotaLoading = true;
  const version = quotaVersion;
  try {
    const response = await fetch(config.quotaUrl);
    if (!response.ok) throw new Error("Quota unavailable");
    const budget = await response.json();
    if (!startingRanked && quotaVersion === version) setQuota(budget);
  } catch {
    if (remaining === undefined) quotaLabel.textContent = "Счётчик попыток недоступен";
    quotaRetryAt = performance.now() + 15000;
  } finally {
    quotaLoading = false;
  }
}

async function startRanked() {
  if (startButton.disabled) return;
  startingRanked = true;
  updateRankedControls();
  say("Готовим раунд…");
  try {
    pendingAttemptId ||= Array.from(crypto.getRandomValues(new Uint8Array(16)),
      (byte) => byte.toString(16).padStart(2, "0")).join("");
    const response = await sendRanked(config.startUrl, { attempt_id: pendingAttemptId, format: "minute" });
    if (response.status < 500 && !response.ok) pendingAttemptId = undefined;
    if (response.status === 401) {
      say("Сессия истекла. Обнови страницу и войди снова.", "miss");
      return;
    }
    if (response.status === 429) {
      setQuota(await response.json());
      say("Попытки закончились. Следующий раунд доступен после обновления.", "miss");
      return;
    }
    if (!response.ok) throw new Error("Start failed");
    const round = await response.json();
    pendingAttemptId = undefined;
    setQuota(round);
    start(round);
  } catch {
    say("Не удалось запустить раунд. Попробуй ещё раз.", "miss");
  } finally {
    startingRanked = false;
    updateRankedControls();
  }
}

async function saveRanked() {
  if (!rankedAttempt || savingRanked) return;
  savingRanked = true;
  updateRankedControls();
  retrySave.hidden = true;
  saveStatus.hidden = false;
  saveStatus.textContent = "Сохраняем результат…";
  const url = config.finishUrl.replace("ATTEMPT_ID", rankedAttempt.id);
  const fields = { answers: JSON.stringify(rankedAttempt.answers) };
  try {
    let response = await sendRanked(url, fields);
    if (response.status === 409) {
      const { wait_ms } = await response.json();
      await new Promise((resolve) => setTimeout(resolve, wait_ms + 100));
      response = await sendRanked(url, fields);
    }
    if (!response.ok) throw new Error("Save failed");
    saveStatus.textContent = "Результат сохранён. В таблице показана твоя лучшая попытка.";
    resultLink.hidden = false;
  } catch {
    saveStatus.textContent = "Не удалось сохранить результат.";
    retrySave.hidden = false;
  } finally {
    savingRanked = false;
    updateRankedControls();
  }
}

function start(round) {
  order = baskets.map((_, route) => route);
  basketRow.append(...baskets);
  heldDirections.clear();
  score = 0;
  misses = 0;
  streak = 0;
  bestStreak = 0;
  wave = 1;
  waveCards = 0;
  lastWaveEffect = undefined;
  rankedAttempt = round ? { id: round.id, answers: [] } : undefined;
  deck = round ? round.terms.map((name) => termsByName.get(name)).reverse() : practiceDeck();
  result.hidden = true;
  saveStatus.hidden = true;
  retrySave.hidden = true;
  resultLink.hidden = true;
  setControls(true);
  board.style.setProperty("--pace", 0);
  updateStats();
  startButton.textContent = "Прервать";
  say("Удерживай ← или →, чтобы двигаться. ↓ ускоряет падение.");
  field.focus({ preventScroll: true });
  if (matchMedia("(max-width: 700px)").matches) board.scrollIntoView({ block: "start" });
  const now = performance.now();
  roundEndsAt = now + roundMs;
  renderClock(now);
  spawn(now);
  updateRankedControls();
  if (!document.hidden) frame = requestAnimationFrame(tick);
}

function finish(reason, now = performance.now()) {
  cancelAnimationFrame(frame);
  setPhase("done", now);
  setControls(false);
  heldDirections.clear();
  highlightBasket(undefined);
  clearArrival();
  [...baskets, boost].forEach((element) => element.getAnimations().forEach((animation) => animation.cancel()));
  basketsSettledAt = boostUntil = 0;
  packet.hidden = true;
  waveCue.hidden = true;
  delete field.dataset.exit;
  delete board.dataset.pressure;
  announcement.textContent = "";
  renderClock(now);
  resultTitle.textContent = reason === "time" ? "Время вышло" : "Раунд прерван";
  summary.textContent = "Поймано " + score + " · Ошибок " + misses + " · Лучшая серия " + bestStreak;
  say(rankedAttempt ? "Можно начать новую игру." : "Чтобы попасть в рейтинг, войди через Яндекс ID перед игрой.");
  startButton.textContent = "Играть";
  result.hidden = false;
  resultTitle.focus({ preventScroll: true });
  if (rankedAttempt && reason !== "stopped") saveRanked();
  else updateRankedControls();
}

startButton.addEventListener("click", () => {
  if (phase === "idle" || phase === "done") {
    if (canPlayRanked) startRanked();
    else start();
  } else {
    const now = performance.now();
    advance(now);
    if (phase !== "done") finish("stopped", now);
  }
});
if (canPlayRanked) {
  retrySave.addEventListener("click", saveRanked);
  loadQuota();
  setInterval(() => {
    const now = performance.now();
    if (resetAt && now >= Math.max(resetAt, quotaRetryAt)) loadQuota();
    updateRankedControls();
  }, 1000);
}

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
  if (!document.hidden) loadQuota();
  if (phase === "idle" || phase === "done") return;
  if (document.hidden) {
    cancelAnimationFrame(frame);
    heldDirections.clear();
  } else {
    lastMotion = performance.now();
    frame = requestAnimationFrame(tick);
  }
});

new ResizeObserver(measureLayout).observe(dropZone);
startButton.disabled = false;
updateRankedControls();
