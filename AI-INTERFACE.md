# Taher AI interface

Taher can keep its human bar on screen while a local AI agent talks to the same running app. The agent interface does not open a window, take focus, hide the bar, or block clicks.

It listens only on `127.0.0.1`. It is not reachable from the network.

## Turn it on or off

Settings → **Let a local AI agent talk to Taher in the background**. The default is on.

When it is on, Taher writes the address to `agent-endpoint.json` in its app data folder:

- Windows: `%APPDATA%\Taher\agent-endpoint.json`
- This Linux preview: `~/.config/taher/agent-endpoint.json`

The usual address is `http://127.0.0.1:17831`. If that port is taken, Taher uses the next free port and records it in that file.

## Token

On first launch Taher creates a local token and stores it in:

- Windows: `%APPDATA%\Taher\agent-token.txt`
- Linux preview: `~/.config/taher/agent-token.txt`

Send the token on every request, either as:

```http
Authorization: Bearer TOKEN
```

or:

```http
X-Taher-Token: TOKEN
```

Requests without the token get `401`. The token is not shown in the bar. Do not copy it off this PC.

## HTTP API

All routes need the token.

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/v1/state` | Bar position, widgets, timer, focus, to-dos, stash, default AI provider, and local usage counters |
| POST | `/v1/todos` | `{ "text": "Mail the tickets" }` adds a to-do |
| POST | `/v1/todos/complete` | `{ "id": "t1" }` or `{ "text": "Book the train" }` marks it done |
| POST | `/v1/timer` | `{ "minutes": 10 }` starts a timer. `{ "stop": true }` stops it |
| POST | `/v1/focus` | `{ "minutes": 25 }` starts focus. `{ "stop": true }` stops it |
| POST | `/v1/notify` | `{ "body": "Standup in 5", "from": "Agent" }` shows a short note on the center pill |
| POST | `/v1/search` | `{ "query": "starry" }` returns Spotlight-style file results without opening the overlay |
| POST | `/v1/ask` | `{ "prompt": "Summarize today" }` asks the selected provider through Taher's own key path |

Example:

```bash
TOKEN=$(cat "$HOME/.config/taher/agent-token.txt")
curl -s http://127.0.0.1:17831/v1/state -H "Authorization: Bearer $TOKEN"
curl -s http://127.0.0.1:17831/v1/todos -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"text":"Mail the tickets"}'
```

Changes show up in the human UI live. A new to-do appears in the hover panel. A timer or focus session replaces the center clock. A notify message uses the center pill for a few seconds.

`/v1/ask` uses the same provider path as the AI panel. If that provider has no saved key, the reply says a key is needed. The agent interface cannot read or change API keys.

## MCP

The same token also unlocks a small MCP server at `POST http://127.0.0.1:17831/mcp`.

Supported methods: `initialize`, `tools/list`, `tools/call`, and `ping`.

Tools:

- `taher_state`
- `taher_add_todo`
- `taher_complete_todo`
- `taher_timer`
- `taher_focus`
- `taher_notify`
- `taher_search`
- `taher_ask`

## What the agent cannot do

The AI interface cannot:

- quit Taher
- hide or restore the Windows taskbar
- uninstall Taher
- read or change API keys

Those stay with the person using the laptop.
