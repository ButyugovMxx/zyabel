"use strict";

const relay = document.querySelector("#relay-game");
const board = document.querySelector("#relay-board");
const phaseLabel = document.querySelector("#phase-label");
const statusLine = document.querySelector("#relay-status");
const senderName = document.querySelector("#sender-name");
const receiverName = document.querySelector("#receiver-name");
const createButton = document.querySelector("#create-line");
const acceptButton = document.querySelector("#accept-packet");
const sendForm = document.querySelector("#send-packet");
const sendButton = sendForm?.querySelector("button");
const invite = document.querySelector("#invite");
const inviteQr = document.querySelector("#invite-qr");
const inviteUrl = document.querySelector("#invite-url");
const secondTab = document.querySelector("#second-tab");
const copy = document.querySelector("#copy-invite");
const receipt = document.querySelector("#receipt");
const receiptTitle = document.querySelector("#receipt-title");
const receiptMessage = document.querySelector("#receipt-message");

const receiving = Boolean(relay.dataset.receive);
const storageKey = "zyabel-relay-" + relay.dataset.station;
let line = relay.dataset.receive || getSavedLine();
let current = null;
let polling = 0;
let version = 0;
let busy = false;

function getSavedLine() {
  try {
    return sessionStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function saveLine(value) {
  try {
    if (value) sessionStorage.setItem(storageKey, value);
    else sessionStorage.removeItem(storageKey);
  } catch {
    // The line stays available in this tab when browser storage is disabled.
  }
}

function setStatus(message, tone = "") {
  if (statusLine.textContent !== message) statusLine.textContent = message;
  statusLine.dataset.tone = tone;
}

function statusEndpoint() {
  return relay.dataset.endpoint + "/" + line + (receiving ? "?receive=1" : "");
}

async function request(url, fields) {
  const options = fields ? {
    method: "POST",
    body: new URLSearchParams({ token: relay.dataset.token, ...fields }),
  } : {};
  const response = await fetch(url, { ...options, cache: "no-store" });
  if (!response.ok) {
    const error = new Error("Relay rejected the request");
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function loadInvite() {
  if (receiving) return;
  const url = new URL(relay.dataset.inviteBase, location.origin);
  url.searchParams.set("receive", line);
  secondTab.href = url.href;
  inviteUrl.value = url.href;
  inviteUrl.hidden = true;
  inviteQr.src = relay.dataset.endpoint + "/" + line + "/qr.png";
  copy.textContent = "Копировать ссылку";
}

function controls() {
  const phase = current?.phase;
  if (createButton) {
    createButton.hidden = Boolean(phase && phase !== "received") || Boolean(line && !current);
    createButton.disabled = busy;
    if (phase === "received") createButton.textContent = "Открыть новую линию";
    invite.hidden = phase !== "waiting" && phase !== "connected";
    sendForm.hidden = invite.hidden;
    sendButton.disabled = busy || phase !== "connected";
  }
  if (acceptButton) {
    acceptButton.hidden = phase !== "sent";
    acceptButton.disabled = busy;
  }
}

function show(next) {
  const previous = current?.phase;
  current = next;
  board.dataset.phase = next.phase;
  senderName.textContent = next.sender || "—";
  receiverName.textContent = next.receiver || "—";
  receipt.hidden = next.phase !== "received";
  controls();

  switch (next.phase) {
    case "waiting":
      phaseLabel.textContent = "Ожидание получателя";
      setStatus("Линия открыта. Ждём второй экран.");
      break;
    case "connected":
      phaseLabel.textContent = "Есть связь";
      setStatus(receiving ? "Ты на линии. Ждём пакет от отправителя." : "Второй экран подключился. Можно отправить пакет.");
      break;
    case "sent":
      phaseLabel.textContent = receiving ? "Пакет на приёме" : "Ожидание приёма";
      setStatus(receiving ? "Пакет пришёл. Прими его, чтобы отправитель получил подтверждение." : "Пакет отправлен. Ждём подтверждение.");
      break;
    case "received": {
      const elapsed = new Intl.NumberFormat("ru", { maximumFractionDigits: 1 }).format(next.delivery_ms / 1000);
      phaseLabel.textContent = "Доставлено";
      receiptMessage.textContent = next.message;
      setStatus(receiving ? "Подтверждение ушло отправителю." : "Подтверждение от получателя пришло через " + elapsed + " с.");
      if (previous !== "received") receiptTitle.focus({ preventScroll: true });
      break;
    }
  }
}

function schedule() {
  clearTimeout(polling);
  if (line && current?.phase !== "received") polling = setTimeout(poll, 750);
}

function closeLine(message) {
  line = null;
  current = null;
  if (!receiving) saveLine(null);
  board.dataset.phase = "idle";
  phaseLabel.textContent = "Линия закрыта";
  receipt.hidden = true;
  controls();
  setStatus(message, "error");
}

async function poll() {
  const currentVersion = version;
  if (!line || busy) return;
  try {
    const next = await request(statusEndpoint());
    if (currentVersion === version) {
      show(next);
      schedule();
    }
  } catch (error) {
    if (currentVersion !== version) return;
    if (error.status === 401) closeLine("Сессия закончилась. Войди через Яндекс ID ещё раз.");
    else if (error.status === 403 || error.status === 404) closeLine("Эта линия уже закрыта. Можно открыть новую.");
    else {
      setStatus("Связь прервалась. Пробуем подключиться снова…", "error");
      schedule();
    }
  }
}

async function change(action, fields = {}) {
  if (busy) return;
  version += 1;
  clearTimeout(polling);
  busy = true;
  controls();

  try {
    const path = action === "create" ? relay.dataset.endpoint : relay.dataset.endpoint + "/" + line + "/" + action;
    const next = await request(path, fields);
    if (action === "create") {
      line = next.line;
      saveLine(line);
      loadInvite();
    }
    show(next);
  } catch (error) {
    if (action === "join") {
      closeLine(error.status === 409
        ? "К этой линии уже подключился другой получатель."
        : "Подключиться не удалось. Попроси отправителя открыть новую линию.");
    } else if (error.status === 404) {
      closeLine("Эта линия уже закрыта. Можно открыть новую.");
    } else if (error.status === 401) {
      closeLine("Сессия закончилась. Войди через Яндекс ID ещё раз.");
    } else {
      setStatus("Команда не сработала. Попробуй ещё раз.", "error");
    }
  } finally {
    busy = false;
    controls();
    schedule();
  }
}

if (receiving) {
  acceptButton.addEventListener("click", () => change("receive"));
  change("join");
} else {
  createButton.addEventListener("click", () => change("create"));
  sendForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const message = sendForm.elements.message.value.trim();
    if (message) change("send", { message });
    else setStatus("Напиши сообщение перед отправкой.", "error");
  });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl.value);
      copy.textContent = "Ссылка скопирована";
    } catch {
      inviteUrl.hidden = false;
      inviteUrl.focus();
      inviteUrl.select();
    }
  });

  if (line) {
    loadInvite();
    poll();
  } else {
    controls();
  }
}
