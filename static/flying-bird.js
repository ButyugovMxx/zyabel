"use strict";

const flyingBird = document.querySelector(".flying-bird");
const birdReducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let birdPosition;
let birdAnimation;
let birdTimer;

function birdPerch(right) {
  const width = flyingBird.offsetWidth;
  const height = flyingBird.offsetHeight;
  return {
    x: right ? Math.max(0, innerWidth - width - 12) : 12,
    y: Math.max(0, Math.min(80, innerHeight - height - 12)),
  };
}

function placeBird() {
  const right = birdPosition ? birdPosition.right : true;
  birdPosition = { ...birdPerch(right), right };
  flyingBird.style.transform = `translate(${birdPosition.x}px, ${birdPosition.y}px)`;
}

function scheduleBird() {
  clearTimeout(birdTimer);
  if (!birdReducedMotion.matches && !document.hidden) {
    birdTimer = setTimeout(flyBird, 9000 + Math.random() * 6000);
  }
}

function flyBird() {
  if (birdAnimation) return;
  const destination = { ...birdPerch(!birdPosition.right), right: !birdPosition.right };
  const start = birdPosition;
  flyingBird.style.setProperty("--bird-direction", destination.right ? "-1" : "1");
  if (birdReducedMotion.matches) {
    birdPosition = destination;
    flyingBird.style.transform = `translate(${destination.x}px, ${destination.y}px)`;
    return;
  }
  flyingBird.dataset.flying = "true";
  birdAnimation = flyingBird.animate([
    { transform: `translate(${start.x}px, ${start.y}px)` },
    { transform: `translate(${start.x + (destination.x - start.x) * .3}px, ${start.y + 35}px)` },
    { transform: `translate(${start.x + (destination.x - start.x) * .7}px, ${Math.max(8, start.y - 45)}px)` },
    { transform: `translate(${destination.x}px, ${destination.y}px)` },
  ], { duration: 1900, easing: "ease-in-out" });
  birdAnimation.onfinish = () => {
    birdPosition = destination;
    flyingBird.style.transform = `translate(${destination.x}px, ${destination.y}px)`;
    birdAnimation = null;
    delete flyingBird.dataset.flying;
    scheduleBird();
  };
}

flyingBird.addEventListener("click", flyBird);

window.addEventListener("resize", () => {
  if (birdAnimation) {
    birdAnimation.cancel();
    birdAnimation = null;
    delete flyingBird.dataset.flying;
  }
  placeBird();
});

document.addEventListener("visibilitychange", scheduleBird);
birdReducedMotion.addEventListener("change", scheduleBird);
placeBird();
scheduleBird();
