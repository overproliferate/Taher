const PROVIDERS = {
  grok: {
    id: "grok",
    name: "Grok",
    vendor: "xAI",
    model: "grok-4.7",
    endpoint: "https://api.x.ai/v1/chat/completions"
  },
  gemini: {
    id: "gemini",
    name: "Gemini",
    vendor: "Google",
    model: "gemini-2.5-flash",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
  },
  claude: {
    id: "claude",
    name: "Claude",
    vendor: "Anthropic",
    model: "claude-opus-5-6",
    endpoint: "https://api.anthropic.com/v1/messages"
  },
  openai: {
    id: "openai",
    name: "ChatGPT",
    vendor: "OpenAI",
    model: "gpt-4o-mini",
    endpoint: "https://api.openai.com/v1/chat/completions"
  }
};

function providerList() {
  return [
    ...Object.values(PROVIDERS).map((p) => ({
      id: p.id,
      name: p.name,
      vendor: p.vendor,
      model: p.model
    })),
    { id: "jarvis", name: "Jarvis (Grok Bot)", vendor: "Grok Bot", model: "" }
  ];
}

function tokenOrNull(value) {
  return Number.isFinite(value) ? Number(value) : null;
}

function textFromChat(json) {
  const content = json?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === "string" ? part : part?.text || "")).join("");
  }
  return "";
}

function parseResponse(provider, json) {
  if (!json || typeof json !== "object") {
    return { ok: false, text: "", inputTokens: null, outputTokens: null, usageAvailable: false, error: "Empty response" };
  }
  if (json.error) {
    const message = typeof json.error === "string" ? json.error : (json.error.message || "Provider error");
    return { ok: false, text: "", inputTokens: null, outputTokens: null, usageAvailable: false, error: message };
  }

  let text = "";
  let inputTokens = null;
  let outputTokens = null;

  if (provider === "claude") {
    text = Array.isArray(json.content)
      ? json.content.filter((part) => part && part.type === "text").map((part) => part.text || "").join("")
      : "";
    inputTokens = tokenOrNull(json.usage?.input_tokens);
    outputTokens = tokenOrNull(json.usage?.output_tokens);
  } else if (provider === "gemini") {
    const parts = json.candidates?.[0]?.content?.parts;
    text = Array.isArray(parts) ? parts.map((part) => part?.text || "").join("") : "";
    inputTokens = tokenOrNull(json.usageMetadata?.promptTokenCount);
    const candidates = tokenOrNull(json.usageMetadata?.candidatesTokenCount);
    const thoughts = tokenOrNull(json.usageMetadata?.thoughtsTokenCount);
    if (candidates == null && thoughts == null) outputTokens = null;
    else outputTokens = (candidates || 0) + (thoughts || 0);
  } else {
    text = textFromChat(json);
    inputTokens = tokenOrNull(json.usage?.prompt_tokens);
    outputTokens = tokenOrNull(json.usage?.completion_tokens);
  }

  const usageAvailable = inputTokens != null || outputTokens != null;
  if (!text) {
    return { ok: false, text: "", inputTokens, outputTokens, usageAvailable, error: "The provider returned no reply text" };
  }
  return { ok: true, text, inputTokens, outputTokens, usageAvailable, error: "" };
}

function buildRequest(provider, messages, apiKey, model) {
  const spec = PROVIDERS[provider];
  if (!spec) throw new Error("Unknown provider");
  const chosen = model || spec.model;
  const history = (messages || []).filter((m) => m && (m.role === "user" || m.role === "assistant") && m.text);

  if (provider === "claude") {
    return {
      url: spec.endpoint,
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: {
        model: chosen,
        max_tokens: 1024,
        messages: history.map((m) => ({ role: m.role, content: m.text }))
      }
    };
  }

  if (provider === "gemini") {
    return {
      url: spec.endpoint.replace(spec.model, encodeURIComponent(chosen)),
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: {
        contents: history.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.text }]
        }))
      }
    };
  }

  return {
    url: provider === "grok" ? PROVIDERS.grok.endpoint : PROVIDERS.openai.endpoint,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`
    },
    body: {
      model: chosen,
      messages: history.map((m) => ({ role: m.role, content: m.text }))
    }
  };
}

function maskHint(key) {
  const text = String(key || "");
  if (text.length < 4) return "saved";
  return `••••${text.slice(-4)}`;
}

function startOfDay(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function startOfMonth(now) {
  const d = new Date(now);
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function emptyBucket() {
  return { requests: 0, inputTokens: 0, outputTokens: 0, inputUnavailable: 0, outputUnavailable: 0 };
}

function addJarvis(bucket, event) {
  if (event.kind === "reply") bucket.replies += 1;
  else bucket.sent += 1;
}

function addEvent(bucket, event) {
  bucket.requests += 1;
  if (event.inputTokens == null) bucket.inputUnavailable += 1;
  else bucket.inputTokens += event.inputTokens;
  if (event.outputTokens == null) bucket.outputUnavailable += 1;
  else bucket.outputTokens += event.outputTokens;
}

function summarizeUsage(events, now = Date.now()) {
  const day = startOfDay(now);
  const month = startOfMonth(now);
  const out = {};
  for (const id of Object.keys(PROVIDERS)) {
    out[id] = { today: emptyBucket(), month: emptyBucket() };
  }
  out.jarvis = {
    today: { sent: 0, replies: 0 },
    month: { sent: 0, replies: 0 }
  };
  for (const event of events || []) {
    if (!out[event.provider]) continue;
    const at = new Date(event.at).getTime();
    if (!Number.isFinite(at)) continue;
    if (event.provider === "jarvis") {
      if (at >= month) addJarvis(out.jarvis.month, event);
      if (at >= day) addJarvis(out.jarvis.today, event);
      continue;
    }
    if (at >= month) addEvent(out[event.provider].month, event);
    if (at >= day) addEvent(out[event.provider].today, event);
  }
  return out;
}

function formatUsage(bucket) {
  if (bucket && (bucket.sent != null || bucket.replies != null) && bucket.requests == null) {
    return `${bucket.sent || 0} messages sent · ${bucket.replies || 0} replies received`;
  }
  const input = bucket.inputUnavailable && !bucket.inputTokens
    ? "input tokens unavailable"
    : `${bucket.inputTokens} in${bucket.inputUnavailable ? " (some unavailable)" : ""}`;
  const output = bucket.outputUnavailable && !bucket.outputTokens
    ? "output tokens unavailable"
    : `${bucket.outputTokens} out${bucket.outputUnavailable ? " (some unavailable)" : ""}`;
  return `${bucket.requests} requests · ${input} · ${output}`;
}

module.exports = {
  PROVIDERS,
  providerList,
  parseResponse,
  buildRequest,
  maskHint,
  summarizeUsage,
  formatUsage
};
