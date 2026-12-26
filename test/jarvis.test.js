const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildJarvisPost,
  matchReplies,
  jarvisConnectionState,
  repliesUrl
} = require("../electron/jarvis");

test("the Jarvis webhook body carries the message id, text, recent turns, and sent time", () => {
  const history = Array.from({ length: 12 }, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    text: `turn ${i}`,
    provider: "jarvis"
  }));
  const req = buildJarvisPost({
    webhookUrl: "https://hooks.example/jarvis",
    senderKey: "sender-secret",
    id: "11111111-1111-4111-8111-111111111111",
    text: "Can you check the bar?",
    history,
    sentAt: "2026-12-24T05:41:00.000Z"
  });

  assert.equal(req.url, "https://hooks.example/jarvis");
  assert.equal(req.method, "POST");
  assert.equal(req.headers.authorization, "Bearer sender-secret");
  assert.equal(req.headers["x-webhook-key"], "sender-secret");
  assert.equal(req.headers["content-type"], "application/json");
  assert.deepEqual(req.body, {
    id: "11111111-1111-4111-8111-111111111111",
    text: "Can you check the bar?",
    history: history.slice(-10).map((turn) => ({ role: turn.role, text: turn.text })),
    sentAt: "2026-12-24T05:41:00.000Z"
  });
  assert.equal(JSON.stringify(req).includes("sender-secret"), true);
  assert.equal(JSON.stringify(req.body).includes("sender-secret"), false);
});

test("a Jarvis reply is accepted only when its id matches a message Taher sent", () => {
  const matched = matchReplies({
    pendingIds: ["msg-a", "msg-b"],
    lastSeq: 4,
    replies: [
      { seq: 5, id: "someone-else", text: "Ignore this" },
      { seq: 6, id: "msg-b", text: "The bar is clear." },
      { seq: 3, id: "msg-a", text: "Too old" },
      { seq: 7, id: "msg-a", text: "Late reply" }
    ]
  });

  assert.deepEqual(matched.accepted, [
    { seq: 6, id: "msg-b", text: "The bar is clear." },
    { seq: 7, id: "msg-a", text: "Late reply" }
  ]);
  assert.equal(matched.lastSeq, 7);
  assert.deepEqual(matched.pendingIds, []);
});

test("Jarvis chat says it is not connected when the bridge fields are empty", () => {
  const empty = jarvisConnectionState({});
  assert.equal(empty.configured, false);
  assert.equal(empty.message, "Jarvis isn't connected yet");

  const partial = jarvisConnectionState({
    webhookUrl: "https://hooks.example/jarvis",
    senderKey: "sender-secret",
    inboxUrl: "https://inbox.example",
    inboxToken: ""
  });
  assert.equal(partial.configured, false);
  assert.equal(partial.message, "Jarvis isn't connected yet");

  const ready = jarvisConnectionState({
    webhookUrl: "https://hooks.example/jarvis",
    senderKey: "sender-secret",
    inboxUrl: "https://inbox.example/",
    inboxToken: "inbox-secret"
  });
  assert.equal(ready.configured, true);
  assert.equal(ready.message, "");
  assert.equal(repliesUrl("https://inbox.example/", 6), "https://inbox.example/replies?after=6");
});
