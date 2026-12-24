const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const { createAgentServer } = require("../electron/agent");

function request(port, { method = "GET", path = "/v1/state", token, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1",
      port,
      method,
      path,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {})
      }
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") });
      });
    });
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

test("rejects requests without the local token and blocks forbidden actions", async () => {
  const calls = [];
  const server = createAgentServer({
    token: () => "local-test-token",
    state: async () => ({ ok: true, bar: "top" }),
    addTodo: async (body) => { calls.push(["todo", body.text]); return { ok: true }; },
    completeTodo: async () => ({ ok: true }),
    timer: async () => ({ ok: true }),
    focus: async () => ({ ok: true }),
    notify: async () => ({ ok: true }),
    search: async () => ({ ok: true, results: [] }),
    ask: async () => ({ ok: false, needKey: true })
  });
  const port = await server.start();
  try {
    const denied = await request(port, { path: "/v1/state" });
    assert.equal(denied.status, 401);

    const allowed = await request(port, { path: "/v1/state", token: "local-test-token" });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.body.bar, "top");

    const todo = await request(port, { method: "POST", path: "/v1/todos", token: "local-test-token", body: { text: "Mail the tickets" } });
    assert.equal(todo.status, 200);
    assert.deepEqual(calls, [["todo", "Mail the tickets"]]);

    const quit = await request(port, { method: "POST", path: "/v1/quit", token: "local-test-token", body: {} });
    assert.equal(quit.status, 403);

    const keys = await request(port, { method: "POST", path: "/v1/keys", token: "local-test-token", body: { key: "nope" } });
    assert.equal(keys.status, 403);

    const mcp = await request(port, {
      method: "POST",
      path: "/mcp",
      token: "local-test-token",
      body: { jsonrpc: "2.0", id: 1, method: "tools/list" }
    });
    assert.equal(mcp.status, 200);
    assert.ok(mcp.body.result.tools.some((tool) => tool.name === "taher_state"));
  } finally {
    await server.stop();
  }
});
