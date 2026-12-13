"use strict";

(() => {
  const bird = document.querySelector(".flying-bird");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  // Blender timeline. Each key is [frame, centre x, centre y, bank in degrees].
  const approach = {
    duration: 806, phase: 180, rest: 4776,
    keys: [
      [0, 331, 259, 23], [3, 288, 288, 23], [6, 252, 311, 23], [9, 225, 330, 23],
      [12, 205, 344, 23], [15, 190, 354, 23], [18, 181, 360, 23],
      [21, 174, 365, 23], [24, 169, 368, 23],
    ],
  };
  const turn = {
    duration: 2351, phase: 65, rest: 1676,
    keys: [
      [0, 144, 342, -3], [1, 151, 332, -3], [2, 196, 325, -2], [3, 204, 321, -1],
      [4, 213, 320, 1], [5, 220, 323, 2], [7, 241, 338, 3], [9, 262, 365, 5],
      [11, 279, 397, 6], [13, 286, 423, 8], [14, 286, 436, 9], [16, 280, 460, 12],
      [18, 269, 483, 17], [21, 250, 509, 20], [24, 232, 530, 22], [27, 216, 549, 23],
      [30, 204, 561, 24], [32, 198, 574, 33], [33, 178, 585, 41], [34, 191, 579, 42],
      [36, 227, 558, 43], [38, 274, 521, 44], [40, 314, 468, 44], [42, 345, 409, 44],
      [44, 368, 360, 44], [46, 387, 328, 44], [48, 403, 306, 44], [50, 415, 291, 44],
      [52, 424, 280, 44], [55, 436, 270, 44], [58, 447, 262, 44], [61, 454, 258, 44],
      [65, 459, 255, 42], [70, 463, 251, 39],
    ],
  };
  const cross = {
    duration: 1776, phase: 35, rest: 5200,
    keys: [
      [0, 469, 233, 24], [1, 496, 194, 24], [2, 529, 164, 24], [3, 558, 142, 24],
      [4, 586, 127, 24], [5, 610, 118, 24], [7, 654, 108, 24], [10, 728, 99, 24],
      [13, 813, 95, 24], [15, 873, 97, 24], [18, 966, 109, 24], [21, 1064, 122, 24],
      [24, 1162, 142, 24], [27, 1243, 166, 24], [30, 1303, 186, 24], [33, 1348, 204, 24],
      [36, 1384, 218, 24], [39, 1405, 230, 24], [42, 1423, 240, 24], [45, 1436, 247, 24],
      [49, 1448, 252, 24], [53, 1454, 253, 24],
    ],
  };

  const dive = { duration: 2040, phase: 80, rest: 3500 };
  const skim = { duration: 2300, phase: 20, rest: 4600 };
  const exit = { duration: 1400, phase: 0, rest: 4200 };
  const enter = { duration: 2015, phase: 180, rest: approach.rest };
  const flyBy = { duration: 1950, phase: 40, rest: 3900 };
  const sequence = [approach, turn, cross, dive, skim, exit, enter];
  const clickRoutes = [turn, cross, dive, skim, flyBy];
  const recent = [];
  const repeatPenalty = [6, 3, .65, .28];
  const board = document.querySelector("#arcade-board");
  const ledges = [
    [".portrait-frame, .arcade-basket, .project-symbol", [.5]],
    [".portrait-caption", [.1]],
    [".arcade-meter", [.115, .5, .83]],
    [".ticker, .about-list, .project-list, .project-card + .project-card, .skill-grid, .contact-section, footer, .arcade-board, .router-guide", [.12, .5, .88]],
  ];
  let current = approach;
  let perch;
  let motion;
  let flightStart;
  let exitSide = -1;
  let timer;
  let layoutFrame;

  function viewport() {
    return { width: document.documentElement.clientWidth, height: innerHeight, size: bird.offsetWidth };
  }

  // In the folded pose the toes are forward of the sprite centre, just above the button edge.
  function position({ element, ratio, facing }, { width, height, size }) {
    const rect = element?.getBoundingClientRect();
    const footX = rect ? rect.left + rect.width * ratio : width * ratio;
    return {
      x: footX + facing * size * .18,
      y: rect ? rect.top - size * .33 : height - size * .36,
      facing,
    };
  }

  function activeField() {
    if (!board || ["idle", "done"].includes(board.dataset.phase)) return null;
    return board.querySelector(".arcade-field").getBoundingClientRect();
  }

  function choosePerch(route, from, view, clicked) {
    const { width, height, size } = view;
    const low = route === dive || route === skim;
    const side = !from || from.x < width / 2 ? 1 : -1;
    const goalX = width * (.5 + side * .31);
    const goalY = height * (low ? .83 : .32);
    const obstacles = [...document.querySelectorAll(
      "a, button:not(.flying-bird), summary, .site-nav, .arcade-intro > *, .arcade-stats, " +
      ".arcade-actions, .arcade-feedback, .arcade-result > div, .arcade-ranking-table tr"
    )].map(el => el.getBoundingClientRect()).filter(rect => rect.width);
    const field = activeField();
    const previous = clicked ? recent.map(place => position(place, view)) : [];
    let best;
    let nearby;
    let score = Infinity;

    function consider(element, ratio) {
      const candidate = { element, ratio, facing: -side };
      if (clicked) {
        const foot = position({ element, ratio, facing: 0 }, view).x;
        candidate.facing = foot > from.x ? -1 : 1;
        if (route === flyBy) candidate.facing *= -1;
      }
      if (element?.matches(".portrait-frame")) candidate.facing = 1;
      if (element?.matches(".arcade-meter") && ratio < .2) candidate.facing = -1;
      const { x, y } = position(candidate, view);
      const half = size / 2;
      if (x < half || x > width - half || y < half || y > height - size * .33) return;
      if (field && y > field.top && y - half < field.bottom) return;
      if (obstacles.some(rect => rect.left < x + half && rect.right > x - half &&
          rect.top < y + size * .4 && rect.bottom > y - half)) return;
      if (from && Math.hypot(x - from.x, y - from.y) < size) {
        nearby = candidate;
        return;
      }
      let distance = Math.abs(x - goalX) / width + 1.25 * Math.abs(y - goalY) / height;
      if (clicked) {
        // Avoid immediate returns. A softer penalty for older stops prevents a fixed
        // rotation when there are only four or five places on a small screen.
        const age = previous.findIndex(point => Math.hypot(x - point.x, y - point.y) < size * .85);
        const repeat = repeatPenalty[age] ?? 0;
        const sameLedge = element === perch.element ? .55 : 0;
        distance = repeat + sameLedge + distance * .35 + Math.random();
      }
      if (distance < score) {
        best = candidate;
        score = distance;
      }
    }

    for (const [selector, ratios] of ledges) {
      for (const element of document.querySelectorAll(selector)) {
        if (!element.getClientRects().length) continue;
        if (element.matches(".arcade-basket") && board?.dataset.phase !== "idle") continue;
        for (const ratio of ratios) consider(element, ratio);
        if (clicked && element.clientWidth > size * 6 && ratios.length > 1) {
          for (const ratio of [.3, .7]) consider(element, ratio);
        }
      }
    }
    // The bottom edge is also a landing surface on short pages or between sections.
    if (clicked || !best || (low && position(best, view).y < height * .58)) {
      if (!clicked) score = Infinity;
      for (const ratio of [.16, .32, .5, .68, .84]) consider(null, ratio);
    }
    return best || nearby || null;
  }

  function transform({ x, y, facing }, angle = 0) {
    return `translate(${x}px, ${y}px) scaleX(${facing}) rotate(${angle}deg)`;
  }

  function keyframes(route, start, end, { width, height, size }) {
    const direction = Math.sign(end.x - start.x) || 1;
    const mix = (a, b, t) => a + (b - a) * t;
    const smooth = t => t * t * (3 - 2 * t);
    const frames = [];
    function add(t, x, y, angle, facing = -direction, flip = false) {
      frames.push({ offset: t, transform: transform({ x, y, facing }, angle),
        easing: flip ? "steps(1, end)" : "linear" });
    }

    if (route === flyBy) {
      // Cross the viewport boundary offscreen, reappearing from the other side.
      const left = -size;
      const right = width + size;
      const out = direction > 0 ? left : right;
      const back = direction > 0 ? right : left;
      const high = Math.max(size, Math.min(start.y, end.y) * .65);
      add(0, start.x, start.y, 30, direction);
      add(.16, mix(start.x, out, .18), mix(start.y, high, .6), 36, direction);
      add(.42, out, high, 20, direction, true);
      add(.52, back, high, 16, direction);
      add(.8, mix(back, end.x, .78), mix(high, end.y, .7), 12, direction);
      add(1, end.x, end.y, 26, direction);
      return frames;
    }

    if (route.keys) {
      // Retarget the recorded curves to two actual ledges, retaining the turns and banking.
      const [, x0, y0] = route.keys[0];
      const [last, x1, y1] = route.keys.at(-1);
      const scale = Math.min(height / 950, width / 820);
      const headroom = Math.max(0, Math.min(start.y, end.y) - size * .64);
      const rise = Math.min(scale, headroom / (route === cross ? 160 : 60));
      const depth = height - size * .66 - (start.y + end.y) / 2;
      const descent = depth < size ? -rise * .65 : Math.min(scale, depth / 300);
      for (const [frame, x, y, angle] of route.keys) {
        const t = frame / last;
        const progress = (x - x0) / (x1 - x0);
        const delta = y - mix(y0, y1, t);
        const back = route === turn && frame >= 2 && frame < 33;
        const flip = route === turn && (frame === 1 || frame === 32);
        add(t, mix(start.x, end.x, progress),
          mix(start.y, end.y, smooth(t)) + delta * (delta < 0 ? rise : descent),
          angle, back ? direction : -direction, flip);
      }
      return frames;
    }

    // Ease down into a low pass, then flare before touching the destination.
    const bottom = height - Math.max(size * .66, height * .09);
    for (let i = 0; i <= 56; i++) {
      const t = i / 56;
      const p = smooth(t);
      const x = mix(start.x, end.x, p);
      let y = mix(start.y, end.y, p);
      if (route === dive) {
        const lift = Math.sin(Math.PI * t ** .65) ** 2;
        y = mix(y - lift * height * .22, bottom, Math.sin(Math.PI * t) ** 2);
      } else if (route === skim) {
        const wave = Math.sin(2 * Math.PI * t) ** 2;
        y = mix(y, bottom, Math.sin(Math.PI * t) ** 2) - wave * Math.min(height * .13, size);
      } else {
        y -= Math.sin(Math.PI * t) * Math.min(height * .14, y * .5);
      }
      add(t, x, y, 23 + 9 * Math.sin(2 * Math.PI * t));
    }
    return frames;
  }

  function schedule() {
    clearTimeout(timer);
    if (!document.hidden && !reduced.matches && !motion) {
      timer = setTimeout(next, current.rest);
    }
  }

  function land() {
    motion?.cancel();
    motion = null;
    bird.hidden = !perch;
    if (perch) {
      bird.style.transform = transform(position(perch, viewport()));
      recent.unshift(perch);
      if (recent.length > repeatPenalty.length) recent.pop();
    }
    delete bird.dataset.flying;
    schedule();
  }

  function fly(route, from, clicked = false) {
    clearTimeout(timer);
    motion?.cancel();
    motion = null;
    bird.hidden = false;
    const view = viewport();
    const { width, height, size } = view;
    perch = route === exit ? null : choosePerch(route, from, view, clicked);
    current = perch ? route : exit;
    if (reduced.matches || (!perch && !from)) return land();
    if (!perch) exitSide = from.x < width / 2 ? -size : width + size;
    const end = perch ? position(perch, view) : { x: exitSide, y: height * .45 };
    flightStart = from || {
      x: route === enter ? exitSide : end.x - width * .09,
      y: Math.max(size * .65, end.y - height * .11),
    };
    bird.style.setProperty("--phase", `-${current.phase}ms`);
    bird.dataset.flying = "";
    motion = bird.animate(keyframes(current, flightStart, end, view), current.duration);
    motion.onfinish = land;
  }

  function next(clicked = false) {
    if (motion) return;
    let route = current === enter || current === flyBy ? turn : sequence[sequence.indexOf(current) + 1];
    if (clicked && perch) {
      const options = clickRoutes.filter(option => option !== current);
      route = options[Math.floor(Math.random() * options.length)];
    }
    fly(route, perch && position(perch, viewport()), clicked);
  }

  function refresh() {
    layoutFrame = null;
    if (!perch) return;
    const view = viewport();
    const here = position(perch, view);
    const field = activeField();
    if (here.y < view.size * .5 || here.y > view.height - view.size * .33 ||
        here.x < view.size / 2 || here.x > view.width - view.size / 2 ||
        (field && here.y > field.top && here.y - view.size / 2 < field.bottom) ||
        (perch.element && !perch.element.getClientRects().length) ||
        (perch.element?.matches(".arcade-basket") && board.dataset.phase !== "idle")) {
      const rect = bird.getBoundingClientRect();
      fly(approach, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    } else if (motion) {
      motion.effect.setKeyframes(keyframes(current, flightStart, here, view));
    } else {
      bird.style.transform = transform(here);
    }
  }

  function followPerch() {
    if (!layoutFrame) layoutFrame = requestAnimationFrame(refresh);
  }

  bird.addEventListener("click", () => next(true));
  document.addEventListener("visibilitychange", schedule);
  window.addEventListener("scroll", followPerch, { passive: true });
  window.addEventListener("resize", followPerch);
  new ResizeObserver(followPerch).observe(document.body);
  if (board) new MutationObserver(followPerch).observe(board, { attributeFilter: ["data-phase"] });
  reduced.addEventListener("change", () => {
    if (!perch) return fly(approach);
    land();
  });
  fly(approach);
})();
