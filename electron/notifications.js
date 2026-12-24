const { extractLoginCode } = require("../src/login-code");

const SAMPLE_IDS = new Set(["n1"]);

function isSampleNotification(note) {
  if (!note) return false;
  if (SAMPLE_IDS.has(note.id) && note.body === "Your train tickets") return true;
  return note.title === "Mail" && note.body === "Your train tickets" && !note.app;
}

function cleanNotifications(list) {
  return (Array.isArray(list) ? list : []).filter((note) => note && !isSampleNotification(note));
}

function normalizeNotification(raw) {
  const title = String(raw?.title || "").trim().slice(0, 120);
  const body = String(raw?.body || "").trim().slice(0, 280);
  const app = String(raw?.app || "Windows").trim().slice(0, 48) || "Windows";
  return {
    id: String(raw?.id || `${Date.now()}`),
    app,
    title,
    body,
    time: String(raw?.time || "now").slice(0, 16),
    at: Number(raw?.at) || Date.now(),
    preview: Boolean(raw?.preview)
  };
}

function notificationText(note) {
  return [note?.app, note?.title, note?.body].filter(Boolean).join("\n");
}

function loginCodeFromNotification(note) {
  return extractLoginCode(notificationText(note));
}

function rememberNotification(list, note, limit = 30) {
  const next = [note, ...cleanNotifications(list).filter((item) => item.id !== note.id)];
  return next.slice(0, limit);
}

module.exports = {
  cleanNotifications,
  normalizeNotification,
  loginCodeFromNotification,
  rememberNotification,
  isSampleNotification
};
