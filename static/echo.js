"use strict";

const game = document.querySelector("#echo-game");
const board = document.querySelector("#echo-board");
const operator = game.dataset.station ? JSON.parse(game.dataset.station) : null;
const size = 7;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const names = ["А", "Б", "В"];
const moves = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  Space: [0, 0],
};
const stages = [
  {
    title: "Шлюз",
    objective: "Поставь себя и эхо на площадки А и Б одновременно.",
    hint: "Дойди до площадки А за три хода и запиши маршрут.",
    start: [1, 5],
    pads: [[1, 2], [5, 1]],
    gates: [[3, 3]],
    limit: 8,
  },
  {
    title: "Двойной контур",
    objective: "Удерживай площадки А, Б и В двумя записями и своим игроком.",
    hint: "Запиши площадку А, затем площадку Б. Если дверь ещё закрыта, подожди один ход.",
    start: [0, 5],
    pads: [[0, 2], [3, 2], [6, 1]],
    gates: [[2, 4], [4, 2]],
    limit: 12,
  },
];

function cellId(x, y) {
  return y * size + x;
}

function position(id) {
  return [id % size, Math.floor(id / size)];
}

function makeLevel(stage, mirrored) {
  const convert = ([x, y]) => cellId(mirrored ? size - 1 - x : x, y);
  const gates = stage.gates.map(convert);
  const walls = new Set(stage.gates.flatMap(([x, opening]) =>
    Array.from({ length: size }, (_, y) => y === opening ? null : convert([x, y]))
      .filter((id) => id !== null)));
  return { ...stage, start: convert(stage.start), pads: stage.pads.map(convert), gates, walls };
}

function echoesAt(recordings, turn) {
  return recordings.map(({ path }) => path[Math.min(turn, path.length - 1)]);
}

function drawBoard(level, current, recordings, turn, playable) {
  const previous = !reduceMotion.matches && turn > 0 ? new Map(
    [...board.querySelectorAll("[data-avatar]")].map((avatar) =>
      [avatar.dataset.avatar, avatar.getBoundingClientRect()]),
  ) : null;
  const echoes = echoesAt(recordings, turn);
  const active = new Set([current, ...echoes]);
  const traces = new Set(recordings.flatMap(({ path }) => path));
  const [playerX, playerY] = position(current);
  const fragment = document.createDocumentFragment();

  for (let id = 0; id < size * size; id += 1) {
    const cell = document.createElement("span");
    cell.className = "cell";
    cell.dataset.cell = id;

    const wall = level.walls.has(id);
    const receiver = level.pads.indexOf(id);
    const gate = level.gates.indexOf(id);
    const [x, y] = position(id);
    cell.classList.toggle("wall", wall);
    cell.classList.toggle("traced", traces.has(id));
    cell.classList.toggle("reachable", playable && !wall &&
      Math.abs(x - playerX) + Math.abs(y - playerY) === 1);

    if (receiver !== -1 || gate !== -1) {
      const label = document.createElement("span");
      label.className = "tile-mark";
      if (receiver !== -1) {
        cell.classList.add("receiver");
        cell.classList.toggle("held", active.has(id));
        label.textContent = names[receiver];
      } else {
        const open = active.has(level.pads[gate]);
        cell.classList.add("door");
        cell.classList.toggle("open", open);
        label.textContent = open ? "↔" : "×";
      }
      cell.append(label);
    }

    echoes.forEach((echo, index) => {
      if (echo !== id) return;
      const avatar = document.createElement("span");
      avatar.className = index === 0 ? "avatar echo" : "avatar echo second";
      avatar.dataset.avatar = "echo-" + index;
      avatar.textContent = index + 1;
      cell.append(avatar);
    });

    if (id === current) {
      const avatar = document.createElement("span");
      avatar.className = "avatar player";
      avatar.dataset.avatar = "player";
      avatar.textContent = "◆";
      cell.append(avatar);
    }
    fragment.append(cell);
  }

  board.replaceChildren(fragment);
  if (previous) {
    for (const avatar of board.querySelectorAll("[data-avatar]")) {
      const before = previous.get(avatar.dataset.avatar);
      if (!before) continue;
      const after = avatar.getBoundingClientRect();
      const dx = before.x - after.x;
      const dy = before.y - after.y;
      if (dx || dy) avatar.animate([{ translate: dx + "px " + dy + "px" }, { translate: "0 0" }],
        { duration: 145, easing: "cubic-bezier(.15,.55,.3,1)" });
    }
  }
  if (operator) {
    const held = level.pads.flatMap((id, index) => active.has(id) ? [names[index]] : []);
    const location = level.pads.includes(current) ? "На площадке " + names[level.pads.indexOf(current)]
      : "Строка " + (playerY + 1) + ", столбец " + (playerX + 1);
    board.setAttribute("aria-label", location + ". Активные площадки: " + (held.join(", ") || "пока нет") + ".");
  }
}

if (!operator) {
  const preview = makeLevel(stages[0], false);
  drawBoard(preview, cellId(4, 3), [{ pad: preview.pads[0], path: [preview.start, preview.pads[0]] }], 1, false);
} else {
  startGame(operator);
}

function startGame(operator) {
  const callsign = "ZYB-" + operator.signature.slice(0, 8).toUpperCase();
  const ui = {
    title: document.querySelector("#level-title"),
    progress: document.querySelector("#progress"),
    objective: document.querySelector("#objective"),
    feedback: document.querySelector("#feedback"),
    count: document.querySelector("#echo-count"),
    turn: document.querySelector("#turn-counter"),
    timeline: document.querySelector("#timeline"),
    record: document.querySelector("#record"),
    rewind: document.querySelector("#rewind"),
    reset: document.querySelector("#reset-level"),
    next: document.querySelector("#next-level"),
    result: document.querySelector("#result"),
    resultTitle: document.querySelector("#result-title"),
    waveform: document.querySelector("#waveform"),
    playSound: document.querySelector("#play-sound"),
    arrows: [...document.querySelectorAll("[data-move]")],
  };
  let stageNumber;
  let level;
  let recordings;
  let path;
  let solved;
  let notes;
  let audio;

  document.querySelector("#callsign").textContent = callsign;

  function status(message, tone = "") {
    if (ui.feedback.textContent !== message) ui.feedback.textContent = message;
    ui.feedback.dataset.tone = tone;
  }

  function canRecord() {
    const current = path.at(-1);
    return !solved && recordings.length < level.pads.length - 1 &&
      level.pads.includes(current) && !recordings.some(({ pad }) => pad === current);
  }

  function render() {
    const turn = path.length - 1;
    const canMove = !solved && turn < level.limit;
    drawBoard(level, path.at(-1), recordings, turn, canMove);
    ui.turn.textContent = "Шаг " + turn + " / " + level.limit;
    ui.count.textContent = "Эхо " + recordings.length + " / " + (level.pads.length - 1);
    [...ui.timeline.children].forEach((tick, index) => {
      tick.classList.toggle("used", index < turn);
      tick.classList.toggle("next", index === turn);
    });
    ui.arrows.forEach((button) => { button.disabled = !canMove; });
    ui.record.disabled = !canRecord();
    ui.rewind.disabled = turn === 0;
    ui.reset.hidden = recordings.length === 0;
    ui.next.hidden = !solved || stageNumber === stages.length - 1;
    ui.record.hidden = solved;
  }

  function restart(clearRecordings) {
    if (clearRecordings) recordings = [];
    path = [level.start];
    solved = false;
    ui.result.hidden = true;
    if (recordings.length) {
      status(stageNumber === 0 ? "Эхо идёт к площадке А. Перейди через шлюз к площадке Б."
        : "Подожди, пока эхо дойдёт до своей площадки, и продолжай маршрут.");
    } else {
      status(level.hint);
    }
    render();
  }

  function loadStage(index) {
    stageNumber = index;
    const flip = Number.parseInt(operator.signature[index], 16) % 2 === 1;
    level = makeLevel(stages[index], flip);
    ui.title.textContent = level.title;
    ui.progress.lastChild.textContent = "Уровень " + (index + 1) + " / " + stages.length;
    ui.objective.textContent = level.objective;
    ui.timeline.replaceChildren(...Array.from({ length: level.limit }, () => document.createElement("li")));
    restart(true);
  }

  function revealSignal() {
    const traces = [...recordings.map(({ path }) => path), path];
    const key = Number.parseInt(operator.signature.slice(0, 2), 16);
    notes = traces.flatMap((trace) => trace.map((id) => (id + key) % 12));
    document.querySelector("#result-text").textContent =
      "В этом сигнале записаны движения твоих эхо. Позывной " + callsign + ".";
    const bars = Array.from({ length: 36 }, (_, index) => {
      const bar = document.createElement("span");
      const note = notes[index % notes.length];
      bar.style.setProperty("--height", (22 + note * 7) + "%");
      bar.style.setProperty("--beat", (index * 0.045) + "s");
      return bar;
    });
    ui.waveform.replaceChildren(...bars);
    ui.result.hidden = false;
    ui.resultTitle.focus({ preventScroll: true });
    ui.result.scrollIntoView({ block: "nearest", behavior: reduceMotion.matches ? "auto" : "smooth" });
  }

  function finish() {
    solved = true;
    status("Все площадки включились одновременно.", "success");
    render();
    if (stageNumber < stages.length - 1) {
      ui.next.focus({ preventScroll: true });
    } else {
      revealSignal();
    }
  }

  function step(direction) {
    const turn = path.length - 1;
    if (solved || turn === level.limit) return;
    const current = path.at(-1);
    const [x, y] = position(current);
    const [dx, dy] = moves[direction];
    const nextX = x + dx;
    const nextY = y + dy;
    const next = cellId(nextX, nextY);

    if (nextX < 0 || nextX >= size || nextY < 0 || nextY >= size || level.walls.has(next)) {
      status("Здесь стена. Попробуй другой ход.", "error");
      return;
    }
    const active = new Set([current, ...echoesAt(recordings, turn)]);
    const gate = level.gates.indexOf(next);
    if (gate !== -1 && direction !== "Space" && !active.has(level.pads[gate])) {
      status("Шлюз закрыт. Площадка " + names[gate] + " должна быть занята. Если эхо ещё в пути, подожди ход.", "error");
      return;
    }

    path.push(next);
    const nextActive = new Set([next, ...echoesAt(recordings, turn + 1)]);
    if (level.pads.every((id) => nextActive.has(id))) {
      finish();
      return;
    }

    if (canRecord()) {
      status("Ты на площадке " + names[level.pads.indexOf(next)] + ". Нажми «Записать эхо».", "success");
    } else if (turn + 1 === level.limit) {
      status("Ходы закончились. Сбрось попытку, чтобы пройти путь ещё раз с теми же эхо.", "error");
    } else if (direction === "Space") {
      status("Ты ждёшь ход. Эхо продолжает свой маршрут.");
    } else {
      status(recordings.length ? "Проводи эхо к площадкам и пройди через открытый шлюз." : level.hint);
    }
    render();
  }

  function record() {
    if (!canRecord()) return;
    const pad = path.at(-1);
    recordings.push({ pad, path: [...path] });
    restart(false);
    status("Эхо " + recordings.length + " записано. Оно пройдёт к площадке " +
      names[level.pads.indexOf(pad)] + " и останется на ней.", "success");
  }

  async function playSound() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) {
      ui.playSound.textContent = "Звук недоступен";
      return;
    }
    ui.playSound.disabled = true;
    try {
      audio ??= new Audio();
      await audio.resume();
      ui.waveform.classList.add("playing");
      const start = audio.currentTime;
      notes.forEach((note, index) => {
        const at = start + index * 0.09;
        const oscillator = audio.createOscillator();
        const volume = audio.createGain();
        oscillator.type = index % 3 === 0 ? "triangle" : "sine";
        oscillator.frequency.value = 196 * 2 ** (note / 12);
        volume.gain.setValueAtTime(0.001, at);
        volume.gain.exponentialRampToValueAtTime(0.11, at + 0.012);
        volume.gain.exponentialRampToValueAtTime(0.001, at + 0.14);
        oscillator.connect(volume);
        volume.connect(audio.destination);
        oscillator.start(at);
        oscillator.stop(at + 0.15);
        if (index === notes.length - 1) {
          oscillator.addEventListener("ended", () => {
            ui.playSound.disabled = false;
            ui.waveform.classList.remove("playing");
          }, { once: true });
        }
      });
    } catch {
      ui.playSound.textContent = "Звук недоступен";
      ui.playSound.disabled = false;
    }
  }

  ui.arrows.forEach((button) => button.addEventListener("click", () => step(button.dataset.move)));
  board.addEventListener("click", (event) => {
    const cell = event.target.closest(".reachable");
    if (!cell) return;
    const [x, y] = position(Number(cell.dataset.cell));
    const [fromX, fromY] = position(path.at(-1));
    const direction = Object.keys(moves).find((key) => moves[key][0] === x - fromX &&
      moves[key][1] === y - fromY);
    if (direction) step(direction);
  });
  document.addEventListener("keydown", (event) => {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || solved) return;
    if (!Object.hasOwn(moves, event.code) || event.target.matches("input, textarea, select, [contenteditable]")) return;
    if (event.code === "Space" && event.target.closest("button, a")) return;
    event.preventDefault();
    step(event.code);
  });
  ui.record.addEventListener("click", record);
  ui.rewind.addEventListener("click", () => restart(false));
  ui.reset.addEventListener("click", () => restart(true));
  ui.next.addEventListener("click", () => {
    loadStage(stageNumber + 1);
    board.focus({ preventScroll: true });
  });
  ui.playSound.addEventListener("click", playSound);
  document.querySelector("#play-again").addEventListener("click", () => {
    loadStage(0);
    board.focus();
  });
  loadStage(0);
}
