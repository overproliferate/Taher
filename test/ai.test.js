const test = require("node:test");
const assert = require("node:assert/strict");
const { parseResponse, buildRequest, maskHint, summarizeUsage, formatUsage } = require("../electron/ai");

test("parses Grok chat usage", () => {
  const parsed = parseResponse("grok", {
    choices: [{ message: { content: "Hello from Grok" } }],
    usage: { prompt_tokens: 11, completion_tokens: 4 }
  });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.text, "Hello from Grok");
  assert.equal(parsed.inputTokens, 11);
  assert.equal(parsed.outputTokens, 4);
  assert.equal(parsed.usageAvailable, true);
});

test("parses ChatGPT chat usage", () => {
  const parsed = parseResponse("openai", {
    choices: [{ message: { content: "Hello from ChatGPT" } }],
    usage: { prompt_tokens: 8, completion_tokens: 6 }
  });
  assert.equal(parsed.text, "Hello from ChatGPT");
  assert.equal(parsed.inputTokens, 8);
  assert.equal(parsed.outputTokens, 6);
});

test("parses Claude text and usage", () => {
  const parsed = parseResponse("claude", {
    content: [{ type: "text", text: "Hello from Claude" }],
    usage: { input_tokens: 12, output_tokens: 5 }
  });
  assert.equal(parsed.text, "Hello from Claude");
  assert.equal(parsed.inputTokens, 12);
  assert.equal(parsed.outputTokens, 5);
});

test("parses Gemini text and usage, including thought tokens", () => {
  const parsed = parseResponse("gemini", {
    candidates: [{ content: { parts: [{ text: "Hello from Gemini" }] } }],
    usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3, thoughtsTokenCount: 2 }
  });
  assert.equal(parsed.text, "Hello from Gemini");
  assert.equal(parsed.inputTokens, 9);
  assert.equal(parsed.outputTokens, 5);
});

test("marks missing token usage as unavailable", () => {
  const parsed = parseResponse("openai", {
    choices: [{ message: { content: "No usage block" } }]
  });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.inputTokens, null);
  assert.equal(parsed.outputTokens, null);
  assert.equal(parsed.usageAvailable, false);
});

test("does not invent usage when summarizing missing counts", () => {
  const now = Date.parse("2026-12-24T15:00:00Z");
  const summary = summarizeUsage([
    { provider: "grok", at: "2026-12-24T12:00:00Z", inputTokens: null, outputTokens: null },
    { provider: "grok", at: "2026-12-02T12:00:00Z", inputTokens: 10, outputTokens: 4 }
  ], now);
  assert.equal(summary.grok.today.requests, 1);
  assert.equal(summary.grok.today.inputTokens, 0);
  assert.equal(summary.grok.today.inputUnavailable, 1);
  assert.match(formatUsage(summary.grok.today), /unavailable/);
  assert.equal(summary.grok.month.requests, 2);
  assert.equal(summary.grok.month.inputTokens, 10);
});

test("builds official requests without putting a Gemini key in the URL", () => {
  const grok = buildRequest("grok", [{ role: "user", text: "Hi" }], "secret-key");
  assert.equal(grok.url, "https://api.x.ai/v1/chat/completions");
  assert.equal(grok.headers.authorization, "Bearer secret-key");
  assert.equal(grok.body.model, "grok-4.7");

  const gemini = buildRequest("gemini", [{ role: "user", text: "Hi" }], "secret-key");
  assert.equal(gemini.url.includes("secret-key"), false);
  assert.equal(gemini.headers["x-goog-api-key"], "secret-key");

  const claude = buildRequest("claude", [{ role: "user", text: "Hi" }], "secret-key");
  assert.equal(claude.headers["anthropic-version"], "2023-06-01");
  assert.equal(claude.body.max_tokens, 1024);
});

test("masks a saved key to a short hint", () => {
  assert.equal(maskHint("abcd1234"), "••••1234");
  assert.equal(maskHint("ab"), "saved");
});
