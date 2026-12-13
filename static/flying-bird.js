"use strict";

const flyingBird = document.querySelector(".flying-bird");
const birdArt = flyingBird.querySelector(".flying-bird-art");
const birdReducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let birdPosition;
let birdAnimation;
let birdTurn;
let birdTimer;

function birdBounds() {
  const right = document.documentElement.clientWidth - flyingBird.offsetWidth - 12;
  const bottom = innerHeight - flyingBird.offsetHeight - 12;
  return { left: 12, right: Math.max(12, right), top: Math.min(64, Math.max(0, bottom)), bottom: Math.max(0, bottom) };
}

function withinPerches(point, bounds) {
  return {
    x: Math.max(bounds.left, Math.min(bounds.right, point.x)),
    y: Math.max(bounds.top, Math.min(bounds.bottom, point.y)),
  };
}

function perchBird(point, direction) {
  birdPosition = point;
  flyingBird.style.transform = `translate(${point.x}px, ${point.y}px)`;
  flyingBird.style.setProperty("--bird-direction", direction);
}

function scheduleBird() {
  clearTimeout(birdTimer);
  if (!birdReducedMotion.matches && !document.hidden) {
    birdTimer = setTimeout(flyBird, 5500 + Math.random() * 4000);
  }
}

function cubicPoint([start, first, second, end], t) {
  const u = 1 - t;
  return {
    x: u ** 3 * start.x + 3 * u ** 2 * t * first.x + 3 * u * t ** 2 * second.x + t ** 3 * end.x,
    y: u ** 3 * start.y + 3 * u ** 2 * t * first.y + 3 * u * t ** 2 * second.y + t ** 3 * end.y,
  };
}

function flyBird() {
  if (birdAnimation) return;
  clearTimeout(birdTimer);

  const bounds = birdBounds();
  const start = birdPosition;
  const sign = start.x < (bounds.left + bounds.right) / 2 ? 1 : -1;
  const reach = Math.min(280, (bounds.right - bounds.left) * .48) * (.8 + Math.random() * .2);
  const depth = Math.min(155, (bounds.bottom - bounds.top) * .3);
  const vertical = start.y > bounds.top + depth * .3 ? -1 : 1;
  const destination = withinPerches({ x: start.x + sign * reach, y: start.y + vertical * depth * .4 }, bounds);
  if (birdReducedMotion.matches) {
    perchBird(destination, -sign);
    return;
  }

  const point = (x, y) => withinPerches({ x, y }, bounds);
  const dip = point(start.x + sign * reach * .14, start.y + depth);
  const descent = [
    start,
    point(start.x + sign * reach * .85, start.y - depth * .15),
    point(start.x + sign * reach * .75, start.y + depth * 1.15),
    dip,
  ];
  const ascent = [
    dip,
    point(start.x - sign * reach * .18, start.y + depth * .92),
    point(destination.x - sign * reach * .2, destination.y - depth * .35),
    destination,
  ];
  const sample = (t) => t < .5 ? cubicPoint(descent, t * 2) : cubicPoint(ascent, t * 2 - 1);

  const positions = [];
  const turns = [];
  for (let frame = 0; frame <= 48; frame += 1) {
    const t = frame / 48;
    const here = sample(t);
    const before = sample(Math.max(0, t - .01));
    const after = sample(Math.min(1, t + .01));
    const direction = after.x >= before.x ? -1 : 1;
    const slope = Math.atan2(after.y - before.y, Math.abs(after.x - before.x));
    const bank = -direction * Math.max(-28, Math.min(28, slope * 180 / Math.PI)) * Math.min(1, (1 - t) * 8);
    positions.push({ transform: `translate(${here.x}px, ${here.y}px)` });
    turns.push({ transform: `rotate(${bank}deg) scaleX(${direction})` });
  }

  flyingBird.dataset.flying = "true";
  const timing = { duration: 2300 + Math.random() * 500, easing: "cubic-bezier(.3,.15,.65,1)" };
  birdTurn = birdArt.animate(turns, timing);
  birdAnimation = flyingBird.animate(positions, timing);
  birdAnimation.onfinish = () => {
    perchBird(destination, -sign);
    birdAnimation = null;
    birdTurn.cancel();
    delete flyingBird.dataset.flying;
    scheduleBird();
  };
}

flyingBird.addEventListener("click", flyBird);

window.addEventListener("resize", () => {
  if (birdAnimation) {
    birdAnimation.cancel();
    birdTurn.cancel();
    birdAnimation = null;
    delete flyingBird.dataset.flying;
  }
  perchBird(withinPerches(birdPosition, birdBounds()), flyingBird.style.getPropertyValue("--bird-direction"));
  scheduleBird();
});

document.addEventListener("visibilitychange", scheduleBird);
birdReducedMotion.addEventListener("change", scheduleBird);
const initialBounds = birdBounds();
perchBird(withinPerches({ x: initialBounds.right - 8, y: 112 }, initialBounds), 1);
scheduleBird();
