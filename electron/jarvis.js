const NOT_CONNECTED = "Jarvis isn't connected yet";

function trim(value) {
  return String(value || "").trim();
}

function httpUrl(value) {
  try {
    const parsed = new URL(trim(value));
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}

function jarvisConnectionState(connection) {
  const webhookUrl = httpUrl(connection?.webhookUrl);
  const inboxUrl = httpUrl(connection?.inboxUrl);
  const senderKey = trim(connection?.senderKey);
  const inboxToken = trim(connection?.inboxToken);
  const configured = !!(webhookUrl && inboxUrl && senderKey && inboxToken);
  return {
    configured,
    message: configured ? "" : NOT_CONNECTED,
    webhookUrl,
    inboxUrl
  };
}

function recentTurns(history) {
  return (history || [])
    .filter((turn) => turn && (turn.role === "user" || turn.role === "assistant") && turn.text)
    .slice(-10)
    .map((turn) => ({ role: turn.role, text: String(turn.text) }));
}

function buildJarvisPost({ webhookUrl, senderKey, id, text, history, sentAt }) {
  const key = trim(senderKey);
  return {
    url: trim(webhookUrl),
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
      "x-webhook-key": key
    },
    body: {
      id: String(id || ""),
      text: String(text || ""),
      history: recentTurns(history),
      sentAt: sentAt || new Date().toISOString()
    }
  };
}

function repliesUrl(inboxUrl, after) {
  const base = httpUrl(inboxUrl) || trim(inboxUrl).replace(/\/$/, "");
  const seq = Number.isFinite(Number(after)) ? Number(after) : 0;
  return `${base}/replies?after=${seq}`;
}

function replyList(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.replies)) return payload.replies;
  return [];
}

function matchReplies({ pendingIds, lastSeq, replies }) {
  const pending = new Set(pendingIds || []);
  const accepted = [];
  let seq = Number.isFinite(Number(lastSeq)) ? Number(lastSeq) : 0;
  const ordered = replyList(replies).slice().sort((a, b) => Number(a?.seq) - Number(b?.seq));
  for (const reply of ordered) {
    const nextSeq = Number(reply?.seq);
    if (!Number.isFinite(nextSeq) || nextSeq <= seq) continue;
    seq = nextSeq;
    const id = String(reply?.id || "");
    const text = typeof reply?.text === "string" ? reply.text : "";
    if (!pending.has(id) || !text) continue;
    accepted.push({ seq: nextSeq, id, text });
    pending.delete(id);
  }
  return { accepted, lastSeq: seq, pendingIds: [...pending] };
}

function maskHint(secret) {
  const text = trim(secret);
  if (text.length < 4) return text ? "saved" : "";
  return `••••${text.slice(-4)}`;
}

module.exports = {
  NOT_CONNECTED,
  jarvisConnectionState,
  buildJarvisPost,
  repliesUrl,
  matchReplies,
  maskHint
};
