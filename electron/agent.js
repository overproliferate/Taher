const http = require("http");
const crypto = require("crypto");

const HOST = "127.0.0.1";
const DEFAULT_PORT = 17831;

function timingSafeEqual(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 200_000) {
        reject(new Error("Body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(json);
}

function tokenFrom(req) {
  const header = String(req.headers.authorization || "");
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return String(req.headers["x-taher-token"] || "").trim();
}

function isLocal(req) {
  const addr = req.socket.remoteAddress || "";
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}

const TOOLS = [
  { name: "taher_state", description: "Read the running Taher bar state, widgets, timer, focus, to-dos, stash, default AI provider, and local usage.", inputSchema: { type: "object", properties: {} } },
  { name: "taher_add_todo", description: "Add a to-do. It appears in the human hover panel.", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
  { name: "taher_complete_todo", description: "Mark a to-do done by id or exact text.", inputSchema: { type: "object", properties: { id: { type: "string" }, text: { type: "string" } } } },
  { name: "taher_timer", description: "Start a timer for N minutes, or stop it.", inputSchema: { type: "object", properties: { minutes: { type: "number" }, stop: { type: "boolean" } } } },
  { name: "taher_focus", description: "Start a focus session for N minutes, or stop it.", inputSchema: { type: "object", properties: { minutes: { type: "number" }, stop: { type: "boolean" } } } },
  { name: "taher_notify", description: "Show a short note on the center pill without taking focus.", inputSchema: { type: "object", properties: { body: { type: "string" }, from: { type: "string" } }, required: ["body"] } },
  { name: "taher_search", description: "Run a Spotlight-style search and return results. Does not open the overlay.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "taher_ask", description: "Ask the selected AI provider through Taher's own provider path.", inputSchema: { type: "object", properties: { prompt: { type: "string" }, provider: { type: "string" } }, required: ["prompt"] } }
];

function createAgentServer(api) {
  let server = null;
  let port = DEFAULT_PORT;

  async function dispatch(method, pathname, body) {
    if (method === "GET" && pathname === "/v1/state") return { status: 200, body: await api.state() };
    if (method === "POST" && pathname === "/v1/todos") return { status: 200, body: await api.addTodo(body) };
    if (method === "POST" && pathname === "/v1/todos/complete") return { status: 200, body: await api.completeTodo(body) };
    if (method === "POST" && pathname === "/v1/timer") return { status: 200, body: await api.timer(body) };
    if (method === "POST" && pathname === "/v1/focus") return { status: 200, body: await api.focus(body) };
    if (method === "POST" && pathname === "/v1/notify") return { status: 200, body: await api.notify(body) };
    if (method === "POST" && pathname === "/v1/search") return { status: 200, body: await api.search(body) };
    if (method === "POST" && pathname === "/v1/ask") return { status: 200, body: await api.ask(body) };
    if (pathname === "/v1/quit" || pathname === "/v1/taskbar" || pathname === "/v1/keys" || pathname === "/v1/uninstall") {
      return { status: 403, body: { ok: false, error: "The AI interface cannot quit Taher, change the taskbar, uninstall, or change API keys." } };
    }
    return { status: 404, body: { ok: false, error: "Unknown endpoint" } };
  }

  async function callTool(name, args) {
    if (name === "taher_state") return api.state();
    if (name === "taher_add_todo") return api.addTodo(args || {});
    if (name === "taher_complete_todo") return api.completeTodo(args || {});
    if (name === "taher_timer") return api.timer(args || {});
    if (name === "taher_focus") return api.focus(args || {});
    if (name === "taher_notify") return api.notify(args || {});
    if (name === "taher_search") return api.search(args || {});
    if (name === "taher_ask") return api.ask(args || {});
    return { ok: false, error: "Unknown tool" };
  }

  async function handleMcp(body) {
    const id = body.id ?? null;
    if (body.method === "initialize") {
      return { jsonrpc: "2.0", id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "taher", version: "1.0.0" } } };
    }
    if (body.method === "notifications/initialized" || body.method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }
    if (body.method === "tools/list") {
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    }
    if (body.method === "tools/call") {
      const result = await callTool(body.params?.name, body.params?.arguments || {});
      return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result) }] } };
    }
    return { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } };
  }

  async function onRequest(req, res) {
    if (!isLocal(req)) return send(res, 403, { ok: false, error: "Local requests only" });
    if (!timingSafeEqual(tokenFrom(req), api.token())) return send(res, 401, { ok: false, error: "Missing or invalid token" });
    const url = new URL(req.url || "/", `http://${HOST}`);
    try {
      if (req.method === "POST" && url.pathname === "/mcp") {
        const body = await readBody(req);
        return send(res, 200, await handleMcp(body));
      }
      const body = req.method === "GET" ? {} : await readBody(req);
      const result = await dispatch(req.method, url.pathname, body);
      return send(res, result.status, result.body);
    } catch (err) {
      return send(res, 400, { ok: false, error: err.message || "Bad request" });
    }
  }

  function listen(nextPort) {
    return new Promise((resolve, reject) => {
      const next = http.createServer(onRequest);
      next.on("error", reject);
      next.listen(nextPort, HOST, () => {
        server = next;
        port = nextPort;
        resolve(port);
      });
    });
  }

  return {
    host: HOST,
    get port() { return port; },
    get running() { return !!server; },
    async start() {
      if (server) return port;
      for (let i = 0; i < 8; i++) {
        try { return await listen(DEFAULT_PORT + i); } catch (err) {
          if (err.code !== "EADDRINUSE") throw err;
        }
      }
      throw new Error("No local port available");
    },
    async stop() {
      if (!server) return;
      const current = server;
      server = null;
      await new Promise((resolve) => current.close(() => resolve()));
    }
  };
}

module.exports = { createAgentServer, HOST, DEFAULT_PORT, TOOLS, timingSafeEqual };
