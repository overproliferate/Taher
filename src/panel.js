const scrim = document.getElementById("scrim");
let state = null;
let mode = "start";
let apps = [];
let windows = [];
let filter = "";
let selected = 0;
let query = "";
let spotResults = [];
let spotPreview = null;
let spotSource = "";
let spotSeq = 0;
let aiInfo = null;
let aiProvider = "grok";
let aiDraft = "";
let aiBusy = false;
let aiError = "";
let jarvisWaiting = false;
let jarvisOutgoing = "";

const settingsPages = [
  { name: "Display settings", target: "ms-settings:display" },
  { name: "Bluetooth settings", target: "ms-settings:bluetooth" },
  { name: "Wi-Fi settings", target: "ms-settings:network-wifi" },
  { name: "Sound settings", target: "ms-settings:sound" },
  { name: "Personalization", target: "ms-settings:personalization" },
  { name: "Apps", target: "ms-settings:appsfeatures" }
];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}

function applyPalette(palette) {
  if (!palette) return;
  const root = document.documentElement;
  if (palette.panel) root.style.setProperty("--panel", palette.panel);
  if (palette.pill) root.style.setProperty("--pill", palette.pill);
  if (palette.accent) root.style.setProperty("--accent", palette.accent);
  if (palette.text) root.style.setProperty("--text", palette.text);
}

function applyTheme() {
  const light = state?.theme === "light";
  document.body.classList.toggle("theme-light", light);
  document.body.classList.toggle("theme-dark", !light);
}

function parseMath(input) {
  const text = input.trim().toLowerCase().replace(/,/g, "");
  let m = text.match(/^(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)$/);
  if (m) return (Number(m[1]) / 100) * Number(m[2]);
  m = text.match(/^(\d+(?:\.\d+)?)\s*percent\s*of\s*(\d+(?:\.\d+)?)$/);
  if (m) return (Number(m[1]) / 100) * Number(m[2]);
  if (!/^[\d\s+\-*/().%]+$/.test(text)) return null;
  const expr = text.replace(/(\d+(?:\.\d+)?)%/g, "($1/100)");
  if (!/^[\d\s+\-*/().]+$/.test(expr)) return null;
  try {
    const value = Function(`"use strict"; return (${expr});`)();
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function parseCommand(input) {
  const text = input.trim().toLowerCase();
  let m = text.match(/^timer\s+(\d+)\s*(m|min|mins|minute|minutes|s|sec|secs|second|seconds)?$/);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2] || "min";
    const ms = unit.startsWith("s") ? n * 1000 : n * 60000;
    return { kind: "timer", label: `Start timer ${m[1]} ${unit.startsWith("s") ? "sec" : "min"}`, ms };
  }
  m = text.match(/^focus\s+(\d+)\s*(m|min|mins|minute|minutes)?$/);
  if (m) return { kind: "focus", label: `Start focus ${m[1]} min`, ms: Number(m[1]) * 60000 };
  return null;
}

function parseUnits(input) {
  const text = input.trim().toLowerCase();
  const m = text.match(/^(-?\d+(?:\.\d+)?)\s*([a-z°]+)\s+(?:to|in)\s+([a-z°]+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const from = m[2].replace("°", "");
  const to = m[3].replace("°", "");
  const length = { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 };
  const mass = { mg: 0.001, g: 1, kg: 1000, oz: 28.3495, lb: 453.592 };
  const round = (v) => String(Math.round(v * 1000) / 1000);
  if (length[from] && length[to]) return `${round(n * length[from] / length[to])} ${to}`;
  if (mass[from] && mass[to]) return `${round(n * mass[from] / mass[to])} ${to}`;
  if (["c", "f", "k"].includes(from) && ["c", "f", "k"].includes(to)) {
    const c = from === "c" ? n : from === "f" ? (n - 32) * 5 / 9 : n - 273.15;
    const out = to === "c" ? c : to === "f" ? c * 9 / 5 + 32 : c + 273.15;
    return `${round(out)} ${to}`;
  }
  return null;
}

function spotLocalResults() {
  const q = query.trim().toLowerCase();
  const out = [];
  const math = parseMath(query);
  if (math != null) out.push({ kind: "math", name: String(Math.round(math * 1000) / 1000), detail: "Calculator", icon: apps.find((a) => /calc/i.test(a.name))?.icon });
  const units = parseUnits(query);
  if (units) out.push({ kind: "units", name: units, detail: "Conversion" });
  const cmd = parseCommand(query);
  if (cmd) out.push({ kind: cmd.kind, name: cmd.label, detail: "Command", ms: cmd.ms });
  const pool = [
    ...apps.map((a) => ({ kind: "app", name: a.name, detail: "App", target: a.target, icon: a.icon })),
    ...settingsPages.map((s) => ({ kind: "setting", name: s.name, detail: "Setting", target: s.target })),
    { kind: "setting", name: "Taher settings", detail: "Taher", target: "taher-settings" },
    { kind: "ai", name: q ? `Ask AI: ${query.trim()}` : "Open AI", detail: "AI", prompt: query.trim() }
  ];
  for (const item of pool) {
    if (!q || item.name.toLowerCase().includes(q)) out.push(item);
  }
  return out;
}

function spotGroup(item) {
  if (item.kind === "math" || item.kind === "units") return "Calculator";
  if (item.kind === "app") return "Apps";
  if (item.kind === "setting") return "Settings";
  if (item.kind === "file" || item.kind === "folder") return "Files";
  if (item.kind === "timer" || item.kind === "focus") return "Commands";
  return "Suggestions";
}

function spotIcon(item) {
  if (item.icon) return `<img class="spot-icon" alt="" src="${escapeHtml(item.icon)}" />`;
  if (item.kind === "ai") return `<span class="spot-icon spot-ai" aria-hidden="true">✦</span>`;
  const letter = String(item.name || "?").trim()[0] || "?";
  return `<span class="spot-icon">${escapeHtml(letter.toUpperCase())}</span>`;
}

function spotPreviewHtml(item, preview) {
  if (preview?.preview) {
    return `<img src="${preview.preview}" alt="" /><b>${escapeHtml(preview.name)}</b><span>${escapeHtml(preview.kind || "")}</span><span>${escapeHtml(preview.size || "")}</span><span>${escapeHtml(preview.modified || "")}</span>`;
  }
  if (!item) return `<div class="date">Select a result to preview it.</div>`;
  if (item.kind === "math" || item.kind === "units") {
    return `<div class="spot-calc"><span>${escapeHtml(query.trim())}</span><b>${escapeHtml(item.name)}</b><span>Press Enter to copy</span></div>`;
  }
  if (item.kind === "app") {
    return `${spotIcon(item)}<b>${escapeHtml(item.name)}</b><span>Application</span><span>Press Enter to open</span>`;
  }
  if (item.kind === "ai") {
    return `<b>${escapeHtml(item.name)}</b><span>Ask the selected assistant</span><span>Press Enter to send</span>`;
  }
  if (item.kind === "setting") {
    return `<div class="spot-file">⚙</div><b>${escapeHtml(item.name)}</b><span>Setting</span>`;
  }
  return `${spotIcon(item)}<b>${escapeHtml(item.name)}</b><span>${escapeHtml(item.detail || item.kind || "")}</span>`;
}

function renderSpotlight() {
  scrim.style.placeItems = "start center";
  const preview = spotPreview;
  const selectedItem = spotResults[selected];
  let lastGroup = "";
  const rows = spotResults.map((r, i) => {
    const group = spotGroup(r);
    const heading = group === lastGroup ? "" : `<div class="spot-group">${escapeHtml(group)}</div>`;
    lastGroup = group;
    return `${heading}<button class="result ${i === selected ? "active" : ""}" data-spot="${i}" type="button">
      ${spotIcon(r)}<span>${escapeHtml(r.name)}</span><small>${escapeHtml(r.detail || r.kind)}</small>
    </button>`;
  }).join("");
  scrim.innerHTML = `
    <div class="spot">
      <label class="spot-field">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12.4 12.4 17 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        <input id="spot" placeholder="Spotlight Search" value="${escapeHtml(query)}" />
      </label>
      <div class="spot-body">
        <div class="spot-results">
          ${rows || `<div class="date">${query ? "No matches" : "Type to search this PC"}</div>`}
        </div>
        <aside class="spot-preview">
          ${spotPreviewHtml(selectedItem, preview)}
        </aside>
      </div>
    </div>`;
  const input = document.getElementById("spot");
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

async function refreshSpotlight() {
  const seq = ++spotSeq;
  const local = spotLocalResults().slice(0, 8);
  spotResults = local;
  if (!query.trim()) {
    spotSource = "";
    spotPreview = null;
    selected = 0;
    renderSpotlight();
    return;
  }
  renderSpotlight();
  const found = await window.taher.searchFiles(query);
  if (seq !== spotSeq || mode !== "spotlight") return;
  const files = (found.files || []).map((f) => ({
    kind: f.kind === "folder" ? "folder" : "file",
    name: f.name,
    detail: f.kind === "folder" ? "Folder" : "File",
    path: f.path
  }));
  spotSource = found.source || "scan";
  spotResults = [...local, ...files].slice(0, 12);
  const calc = spotResults.findIndex((item) => item.kind === "math" || item.kind === "units");
  selected = calc >= 0 ? calc : Math.min(selected, Math.max(0, spotResults.length - 1));
  await updateSpotPreview();
  if (seq !== spotSeq || mode !== "spotlight") return;
  renderSpotlight();
}

async function updateSpotPreview() {
  const item = spotResults[selected];
  if (!item || (item.kind !== "file" && item.kind !== "folder") || !item.path) {
    spotPreview = null;
    return;
  }
  spotPreview = await window.taher.previewFile(item.path);
}

async function runSpot(item) {
  if (!item) return;
  if (item.kind === "math" || item.kind === "units") {
    try { await navigator.clipboard.writeText(item.name); } catch { /* ignore */ }
  } else if (item.kind === "timer") {
    await window.taher.saveState({ timerEnds: Date.now() + item.ms });
  } else if (item.kind === "focus") {
    await window.taher.saveState({ focusEnds: Date.now() + item.ms });
  } else if (item.target === "taher-settings") {
    mode = "settings";
    renderSettings();
    return;
  } else if (item.kind === "ai") {
    mode = "ai";
    aiDraft = item.prompt || "";
    await renderAi();
    return;
  } else if (item.path) {
    await window.taher.openPath(item.path);
  } else if (item.target) {
    await window.taher.command("launch", { target: item.target });
  }
  window.taher.closePanel();
}

function startResults() {
  const q = query.trim().toLowerCase();
  const out = [];
  const math = parseMath(query);
  if (math != null) out.push({ kind: "math", name: String(Math.round(math * 1000) / 1000), detail: "Calculator" });
  const cmd = parseCommand(query);
  if (cmd) out.push({ kind: cmd.kind, name: cmd.label, detail: "Command", ms: cmd.ms });
  const pool = [
    ...apps.map((a) => ({ kind: "app", name: a.name, detail: "App", target: a.target, icon: a.icon })),
    ...settingsPages.map((s) => ({ kind: "setting", name: s.name, detail: "Setting", target: s.target })),
    { kind: "setting", name: "Taher settings", detail: "Taher", target: "taher-settings" },
    { kind: "file", name: "Documents", detail: "Folder", target: "shell:Personal" },
    { kind: "file", name: "Downloads", detail: "Folder", target: "shell:Downloads" },
    { kind: "file", name: "Desktop", detail: "Folder", target: "shell:Desktop" }
  ];
  for (const item of pool) {
    if (!q || item.name.toLowerCase().includes(q)) out.push(item);
  }
  return out.slice(0, 8);
}

function renderStart() {
  const results = startResults();
  selected = Math.min(selected, Math.max(0, results.length - 1));
  scrim.innerHTML = `
    <div class="sheet">
      <input class="search" id="q" placeholder="Search apps, files, settings, or type a sum" value="${escapeHtml(query)}" />
      <div class="results">
        ${results.map((r, i) => `
          <button class="result ${i === selected ? "active" : ""}" data-index="${i}" type="button">
            <span>${escapeHtml(r.name)}</span><small>${escapeHtml(r.detail)}</small>
          </button>`).join("") || `<div class="date">No matches</div>`}
      </div>
    </div>`;
  const input = document.getElementById("q");
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function visibleWindows() {
  const q = filter.trim().toLowerCase();
  if (!q) return windows;
  return windows.filter((w) => `${w.title} ${w.process}`.toLowerCase().includes(q));
}

function windowKind(process) {
  const p = String(process || "").toLowerCase();
  if (p.includes("explor")) return "files";
  if (p.includes("edge") || p.includes("chrome") || p.includes("browser") || p.includes("firefox")) return "browser";
  if (p.includes("power") || p.includes("cmd") || p.includes("term") || p === "wt" || p.includes("windowsterminal")) return "term";
  if (p.includes("code") || p.includes("devenv")) return "code";
  return "notes";
}

function appGlyph(process) {
  const kind = windowKind(process);
  if (kind === "files") return `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6.2h5.1l1.3 1.5H17v7.6a1.4 1.4 0 0 1-1.4 1.4H4.4A1.4 1.4 0 0 1 3 15.3V6.2z" fill="#f5c451"/></svg>`;
  if (kind === "browser") return `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.2" fill="#3b82f6"/></svg>`;
  if (kind === "term") return `<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.4" y="3.4" width="15.2" height="13.2" rx="2.2" fill="#1f2937"/><path d="M5.4 7.4 8 10l-2.6 2.6" stroke="#86efac" stroke-width="1.4" fill="none"/></svg>`;
  if (kind === "code") return `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.2 5.2 3.4 10l3.8 4.8M12.8 5.2 16.6 10l-3.8 4.8" stroke="#7db4ff" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`;
  return `<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="3" width="12" height="14" rx="2" fill="#e8eef8"/><path d="M7 7.5h6M7 10.5h6M7 13.5h4" stroke="#334155" stroke-width="1.2"/></svg>`;
}

function thumbHtml(w) {
  if (typeof w.preview === "string" && w.preview.startsWith("data:image/")) {
    return `<img class="thumb" src="${w.preview}" alt="" />`;
  }
  const kind = windowKind(w.process);
  const title = escapeHtml(w.title || "Window");
  if (kind === "files") {
    return `<div class="thumb mock files"><div class="cap"><i></i><i></i><i></i>${title}</div><div class="body"><div class="folder"></div><div class="folder"></div><div class="folder"></div><div class="folder"></div></div></div>`;
  }
  if (kind === "browser") {
    return `<div class="thumb mock browser"><div class="cap"><i></i><i></i><i></i>${title}</div><div class="url"></div><div class="page"></div></div>`;
  }
  if (kind === "term") {
    return `<div class="thumb mock term"><div class="cap"><i></i><i></i><i></i>${title}</div><div class="body">PS C:\\Users\\Justin&gt; _<br>ready</div></div>`;
  }
  if (kind === "code") {
    return `<div class="thumb mock code"><div class="cap"><i></i><i></i><i></i>${title}</div><div class="body"><div class="line"></div><div class="line"></div><div class="line short"></div><div class="line"></div></div></div>`;
  }
  return `<div class="thumb mock notes"><div class="cap"><i></i><i></i><i></i>${title}</div><div class="body"><div class="line"></div><div class="line"></div><div class="line short"></div></div></div>`;
}

function renderAlt() {
  const list = visibleWindows();
  if (!list.length) selected = 0;
  else selected = ((selected % list.length) + list.length) % list.length;
  const sample = windows.some((w) => w.sample);
  scrim.style.placeItems = "center";
  scrim.innerHTML = `
    <div class="switcher">
      <div class="filter-line">${filter ? `Filter: ${escapeHtml(filter)}` : "Type a letter or two of a window name"} · release Alt to switch</div>
      ${sample ? `<div class="sample-note">Linux preview: sample windows with drawn thumbnails. Live capture was not available here.</div>` : ""}
      <div class="cards">
        ${list.map((w, i) => `
          <button class="win-card ${i === selected ? "active" : ""}" data-hwnd="${escapeHtml(w.hwnd)}" type="button">
            ${thumbHtml(w)}
            <div class="win-meta">
              <span class="app-ico">${appGlyph(w.process)}</span>
              <div>
                <b>${escapeHtml(w.title)}</b>
                <span>${escapeHtml(w.process || "Window")}</span>
              </div>
            </div>
          </button>`).join("") || `<div class="sheet">No windows match</div>`}
      </div>
    </div>`;
}

function notificationAccessText() {
  const access = state?.notificationAccess || {};
  if (access.status === "allowed") return "Notification access is on. New Windows notifications, including phone notifications mirrored by Phone Link, appear in Taher.";
  return access.detail || "Notification access is needed before Taher can show Windows notifications, including notifications mirrored from a phone.";
}

function renderSettings() {
  scrim.style.placeItems = "start center";
  const walls = ["system", "starry-night.jpg", "great-wave.jpg", "water-lilies.jpg", "irises.jpg"];
  const catalog = window.TaherWidgets.WIDGETS;
  const onBar = new Set([...(state.widgetsLeft || []), ...(state.widgetsRight || [])]);
  const groups = [...new Set(catalog.map((item) => item.group))];
  scrim.innerHTML = `
    <div class="sheet settings-grid">
      <div class="brand">
        <img class="taher-mark mark-on-dark" src="../assets/mark-on-dark.svg" alt="" />
        <img class="taher-mark mark-on-light" src="../assets/mark.svg" alt="" />
        <h2>Taher</h2>
      </div>
      <div class="date">A per-user add-on that runs alongside Windows. Quitting always restores the Windows taskbar.</div>
      <div>
        <div class="date">Appearance</div>
        <div class="choice">
          <button class="chip ${state.theme !== "light" ? "on" : ""}" data-theme="dark" type="button">Dark</button>
          <button class="chip ${state.theme === "light" ? "on" : ""}" data-theme="light" type="button">Light</button>
        </div>
        <div class="date">Taher starts in dark mode. The choice is remembered.</div>
      </div>
      <label class="date"><input id="auto-start" type="checkbox" ${state.autoStart !== false ? "checked" : ""}/> Start Taher when you sign in to Windows</label>
      <div>
        <div class="date">Phone and Windows notifications</div>
        <div class="date">${escapeHtml(notificationAccessText())}</div>
        <div class="choice">
          <button class="chip" id="notification-request" type="button">Request notification access</button>
          <button class="chip" id="notification-settings" type="button">Open Windows notification access</button>
        </div>
        <div class="date">A Samsung phone shows its notifications on this PC through Phone Link, also called Link to Windows. Pair the phone in Phone Link and allow those notifications. Taher then shows them in its own panel. Taher does not invent notifications.</div>
        <div class="date">Windows may still show its own toast beside Taher's panel. Taher does not change Focus Assist or Windows notification settings. To hide the Windows banner and keep the notification readable by Taher, turn off banners for that app in Windows Settings, System, Notifications.</div>
      </div>
      <div class="date">On by default. Taher starts for this Windows user and runs alongside Windows as an add-on. It does not replace the shell, change Winlogon, or install for every user. Turn this off to stop starting at sign-in. Quitting, crashing, or uninstalling restores the taskbar.</div>
      <div>
        <div class="date">Bar position</div>
        <div class="choice">
          <button class="chip ${state.bar === "top" ? "on" : ""}" data-bar="top" type="button">Top</button>
          <button class="chip ${state.bar === "bottom" ? "on" : ""}" data-bar="bottom" type="button">Bottom</button>
        </div>
      </div>
      <div>
        <div class="date">Wallpaper</div>
        <div class="wallpapers">
          ${walls.map((w) => `
            <button data-wall="${w}" class="${state.wallpaper === w ? "on" : ""}" type="button" title="${w}">
              ${w === "system" ? `<span class="date">System</span>` : `<img src="../assets/wallpapers/${w}" alt="" />`}
            </button>`).join("")}
        </div>
      </div>
      <div>
        <div class="date">Widgets · ${catalog.length} available · ${onBar.size} on the bar</div>
        <input class="search" id="widget-filter" placeholder="Filter widgets" />
        <div class="widget-catalog" id="widget-catalog">
          ${groups.map((group) => {
            const items = catalog.filter((item) => item.group === group);
            return `<div class="widget-group" data-group="${group}">
              <div class="date">${group} · ${items.length}</div>
              ${items.map((item) => `
                <div class="widget-row" data-widget-name="${escapeHtml((item.name + " " + item.id).toLowerCase())}">
                  <span>${escapeHtml(item.name)}</span>
                  <button class="chip ${(state.widgetsLeft || []).includes(item.id) ? "on" : ""}" data-left="${item.id}" type="button">Left</button>
                  <button class="chip ${(state.widgetsRight || []).includes(item.id) ? "on" : ""}" data-right="${item.id}" type="button">Right</button>
                </div>`).join("")}
            </div>`;
          }).join("")}
        </div>
      </div>
      <div>
        <div class="date">Weather city</div>
        <input class="search" id="weather-city" value="${escapeHtml(state.weatherCity || "")}" placeholder="City name" />
        <div class="date">Weather uses Open-Meteo. Leave the city empty until you want a forecast. No temperature is invented.</div>
      </div>
      <div>
        <div class="date">Stock symbol</div>
        <input class="search" id="stock-symbol" value="${escapeHtml(state.stockSymbol || "")}" placeholder="Optional symbol" />
      </div>
      <div>
        <div class="date">Account widget keys</div>
        <div class="date">Only widgets that need an account are listed. A saved key is shown as a short hint. Without a key, the widget says it is not connected.</div>
        ${catalog.filter((item) => item.source === "account").map((item) => {
          const hint = state.widgetHints?.[item.id];
          return `<label class="date">${escapeHtml(item.name)}<input class="search widget-key" data-widget-key="${item.id}" type="password" autocomplete="off" placeholder="${hint ? `Saved ${hint}` : "Paste key or token"}" /></label>
            <button class="chip" data-widget-clear="${item.id}" type="button">Remove ${escapeHtml(item.name)} key</button>`;
        }).join("")}
      </div>
      <div>
        <div class="date">Default AI assistant</div>
        <div class="choice" id="ai-default">
          ${["grok", "gemini", "claude", "openai", "jarvis"].map((id) => {
            const label = { grok: "Grok", gemini: "Gemini", claude: "Claude", openai: "ChatGPT", jarvis: "Jarvis (Grok Bot)" }[id];
            return `<button class="chip ${(state.aiProvider || "grok") === id ? "on" : ""}" data-ai-default="${id}" type="button">${label}</button>`;
          }).join("")}
        </div>
        <div class="date">Grok, Gemini, Claude, and ChatGPT use your own API key. Jarvis (Grok Bot) needs no provider API key. Keys stay on this PC. A saved key is shown only as a short hint.</div>
        ${["grok", "gemini", "claude", "openai"].map((id) => {
          const label = { grok: "Grok (xAI)", gemini: "Gemini (Google)", claude: "Claude (Anthropic)", openai: "ChatGPT (OpenAI)" }[id];
          const hint = state.aiHints?.[id];
          return `<label class="date">${label}<input class="search ai-key" data-ai-key="${id}" type="password" autocomplete="off" placeholder="${hint ? `Saved ${hint}` : "Paste API key"}" /></label>
            <button class="chip" data-ai-clear="${id}" type="button">Remove ${label} key</button>`;
        }).join("")}
      </div>
      <div class="jarvis-connection">
        <div class="date">Jarvis connection</div>
        <div class="date">Leave these empty until the webhook and inbox are set. The sender key and inbox token stay on this PC and are shown only as a short hint after saving.</div>
        <label class="date">Webhook URL<input class="search" id="jarvis-webhook" value="${escapeHtml(state.jarvisWebhookUrl || "")}" placeholder="https://" autocomplete="off" /></label>
        <label class="date">Webhook sender key<input class="search jarvis-secret" data-jarvis-secret="senderKey" type="password" autocomplete="off" placeholder="${state.jarvisSenderHint ? `Saved ${state.jarvisSenderHint}` : "Sender key"}" /></label>
        <button class="chip" data-jarvis-clear="senderKey" type="button">Remove sender key</button>
        <label class="date">Inbox URL<input class="search" id="jarvis-inbox" value="${escapeHtml(state.jarvisInboxUrl || "")}" placeholder="https://" autocomplete="off" /></label>
        <label class="date">Inbox token<input class="search jarvis-secret" data-jarvis-secret="inboxToken" type="password" autocomplete="off" placeholder="${state.jarvisInboxHint ? `Saved ${state.jarvisInboxHint}` : "Inbox token"}" /></label>
        <button class="chip" data-jarvis-clear="inboxToken" type="button">Remove inbox token</button>
      </div>
      <div>
        <div class="date">Spotlight shortcut</div>
        <input class="search" id="spot-shortcut" value="${escapeHtml(state.spotlightShortcut || "Control+Space")}" />
        <div class="date">Ctrl+Space opens Spotlight. If that shortcut is taken by an input-language switch, type another Electron accelerator, such as Control+Shift+Space. The Windows key still opens Start search.</div>
      </div>
      <div>
        <div class="date">Spotlight folders</div>
        <input class="search" id="spot-folders" value="${escapeHtml((state.searchFolders || []).join("; "))}" placeholder="Desktop; Documents; Downloads; Pictures" />
        <div class="date">Folder names, or full paths, separated by semicolons.</div>
      </div>
      <div>
        <div class="date">Jarvis desktop URL</div>
        <input class="search" id="desktop-url" value="${escapeHtml(state.desktopUrl || "")}" placeholder="https:// or http:// noVNC page" />
        <div class="date">Leave this empty until the desktop connection is set. Taher does not store a default address, password, or token.</div>
        <button class="chip" id="open-viewer" type="button">Open Jarvis desktop</button>
      </div>
      <label class="date"><input id="ai-interface" type="checkbox" ${state.aiInterface !== false ? "checked" : ""}/> Let a local AI agent talk to Taher in the background</label>
      <div class="date">The agent interface stays on this PC at ${escapeHtml(state.agentAddress || "127.0.0.1")}. It cannot quit Taher, change the taskbar, or change API keys. The token is stored in Taher's app data.</div>
      <label class="date"><input id="hide" type="checkbox" ${state.hideTaskbar ? "checked" : ""}/> Hide the Windows taskbar while Taher runs</label>
      <button class="chip" id="show-taskbar" type="button">Show Windows taskbar</button>
      <button class="quit" id="quit" type="button">Quit Taher and restore the taskbar</button>
    </div>`;
}

async function renderQuick() {
  const stats = await window.taher.command("stats");
  scrim.innerHTML = `
    <div class="sheet quick">
      <h2>Quick controls</h2>
      <div class="toggle-row">
        <button class="toggle ${stats.network ? "on" : ""}" data-open="ms-settings:network-wifi" type="button">Wi-Fi<br><small>${stats.network ? "Connected" : "Offline"}</small></button>
        <button class="toggle" data-open="ms-settings:bluetooth" type="button">Bluetooth<br><small>Open settings</small></button>
        <button class="toggle ${stats.batterySaver ? "on" : ""}" data-open="ms-settings:batterysaver" type="button">Battery saver<br><small>${stats.battery == null ? "Desktop" : stats.battery + "%"}</small></button>
        <button class="toggle" data-open="ms-settings:sound" type="button">Tray<br><small>Sound and devices</small></button>
      </div>
      <label>Sound <span>${Math.round((stats.volume || 0) * 100)}</span></label>
      <input id="volume" type="range" min="0" max="100" value="${Math.round((stats.volume || 0) * 100)}" />
      <label>Brightness <span>${stats.brightness ?? "–"}</span></label>
      <input id="brightness" type="range" min="0" max="100" value="${stats.brightness ?? 70}" />
    </div>`;
}

async function runResult(item) {
  if (!item) return;
  if (item.kind === "math") {
    try { await navigator.clipboard.writeText(item.name); } catch { /* ignore */ }
  } else if (item.kind === "timer") {
    await window.taher.saveState({ timerEnds: Date.now() + item.ms });
  } else if (item.kind === "focus") {
    await window.taher.saveState({ focusEnds: Date.now() + item.ms });
  } else if (item.target === "taher-settings") {
    mode = "settings";
    renderSettings();
    return;
  } else if (item.target) {
    await window.taher.command("launch", { target: item.target });
  }
  window.taher.closePanel();
}

async function activateSelected() {
  const list = visibleWindows();
  const win = list[selected];
  if (win) await window.taher.command("activate", { hwnd: win.hwnd });
  window.taher.closePanel();
}

function toggle(list, id) {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

function usageLine(bucket) {
  if (bucket && (bucket.sent != null || bucket.replies != null) && bucket.requests == null) {
    return `${bucket.sent || 0} messages sent · ${bucket.replies || 0} replies received`;
  }
  if (!bucket) return "0 requests";
  const input = bucket.inputUnavailable && !bucket.inputTokens
    ? "input tokens unavailable"
    : `${bucket.inputTokens} in${bucket.inputUnavailable ? ", some unavailable" : ""}`;
  const output = bucket.outputUnavailable && !bucket.outputTokens
    ? "output tokens unavailable"
    : `${bucket.outputTokens} out${bucket.outputUnavailable ? ", some unavailable" : ""}`;
  return `${bucket.requests} requests · ${input} · ${output}`;
}

async function renderAi() {
  aiInfo = await window.taher.aiStatus();
  if (!aiProvider) aiProvider = aiInfo.defaultProvider || "grok";
  const providers = aiInfo.providers || [];
  const current = providers.find((p) => p.id === aiProvider) || providers[0];
  const hint = aiInfo.hints?.[aiProvider];
  const usage = aiInfo.usage?.[aiProvider] || {};
  const history = (aiInfo.history || []).filter((m) => m.provider === aiProvider);
  const jarvisInfo = aiInfo.jarvis || {};
  const jarvisSelected = aiProvider === "jarvis";
  jarvisWaiting = jarvisSelected && !!jarvisInfo.waiting;
  const subtitle = jarvisSelected
    ? "Jarvis (Grok Bot) · no provider API key"
    : `${current?.name || ""} · ${current?.vendor || ""} · ${(aiInfo.models && aiInfo.models[aiProvider]) || current?.model || ""}`;
  const need = jarvisSelected
    ? (jarvisInfo.configured ? "" : `<div class="ai-need">Jarvis isn't connected yet</div>`)
    : (hint ? "" : `<div class="ai-need">${escapeHtml(current?.name || "This assistant")} needs an API key. Add it in Settings. Taher does not use a shared key.</div>`);
  const thinking = jarvisSelected && (aiBusy || jarvisWaiting)
    ? `<div class="ai-msg assistant"><b>Jarvis (Grok Bot)</b><span>${jarvisInfo.timedOut ? "Jarvis hasn't replied yet" : "Jarvis is thinking…"}</span></div>`
    : "";
  scrim.style.placeItems = "start center";
  scrim.innerHTML = `
    <div class="sheet ai-panel">
      <div class="ai-head">
        <h2>AI</h2>
        <div class="choice">
          ${providers.map((p) => `<button class="chip ${p.id === aiProvider ? "on" : ""}" data-ai-pick="${p.id}" type="button">${escapeHtml(p.name)}</button>`).join("")}
        </div>
      </div>
      <div class="date">${escapeHtml(subtitle)}</div>
      <div class="ai-usage">
        <div><b>Today</b><span>${escapeHtml(usageLine(usage.today))}</span></div>
        <div><b>This month</b><span>${escapeHtml(usageLine(usage.month))}</span></div>
      </div>
      <div class="date">${jarvisSelected ? "Counts are messages sent to Jarvis and replies received on this PC." : "Counts come from this PC’s requests. They are not the provider’s billing total."}</div>
      ${need}
      ${aiError ? `<div class="ai-need">${escapeHtml(aiError)}</div>` : ""}
      <div class="ai-log">
        ${history.map((m) => `<div class="ai-msg ${m.role}"><b>${m.role === "user" ? "You" : escapeHtml(current?.name || "AI")}</b><span>${escapeHtml(m.text)}</span></div>`).join("") || (jarvisOutgoing ? "" : `<div class="date">Ask something. Replies stay in a short local history.</div>`)}
        ${jarvisOutgoing && !history.some((m) => m.role === "user" && m.text === jarvisOutgoing) ? `<div class="ai-msg user"><b>You</b><span>${escapeHtml(jarvisOutgoing)}</span></div>` : ""}
        ${thinking}
      </div>
      <textarea class="ai-prompt" id="ai-prompt" placeholder="Ask ${escapeHtml(current?.name || "the assistant")}">${escapeHtml(aiDraft)}</textarea>
      <div class="choice">
        <button class="chip on" id="ai-send" type="button">${aiBusy ? (jarvisSelected ? "Jarvis is thinking…" : "Sending…") : "Send"}</button>
        <button class="chip" id="ai-clear" type="button">Clear history</button>
        <button class="chip" id="ai-settings" type="button">Settings</button>
      </div>
    </div>`;
  const prompt = document.getElementById("ai-prompt");
  if (prompt) {
    prompt.focus();
    prompt.setSelectionRange(prompt.value.length, prompt.value.length);
  }
}

async function sendAi() {
  const prompt = document.getElementById("ai-prompt");
  const text = (prompt?.value || aiDraft || "").trim();
  if (!text || aiBusy) return;
  aiBusy = true;
  aiError = "";
  aiDraft = aiProvider === "jarvis" ? "" : text;
  if (aiProvider === "jarvis") {
    jarvisWaiting = true;
    jarvisOutgoing = text;
  }
  await renderAi();
  const result = await window.taher.aiChat({ provider: aiProvider, prompt: text });
  aiBusy = false;
  jarvisOutgoing = "";
  if (!result.ok) {
    aiError = result.error || "The assistant could not answer.";
    jarvisWaiting = false;
    aiDraft = text;
    await renderAi();
    return;
  }
  aiDraft = "";
  jarvisWaiting = !!result.pending;
  await renderAi();
}

async function openSettings() {
  const info = await window.taher.aiStatus();
  const widgetHints = await window.taher.widgetHints();
  state = {
    ...state,
    aiHints: info.hints || {},
    aiProvider: info.defaultProvider || state.aiProvider,
    widgetHints,
    jarvisWebhookUrl: info.jarvis?.webhookUrl || state.jarvisWebhookUrl || "",
    jarvisInboxUrl: info.jarvis?.inboxUrl || state.jarvisInboxUrl || "",
    jarvisSenderHint: info.jarvis?.senderHint || "",
    jarvisInboxHint: info.jarvis?.inboxHint || ""
  };
  applyTheme();
  renderSettings();
}

async function boot() {
  const ready = await window.taher.ready();
  state = ready.state;
  applyPalette(ready.palette);
  applyTheme();
  window.taher.on("state", (next) => {
    state = { ...state, ...next };
    applyPalette(next.palette);
    applyTheme();
  });
  window.taher.on("jarvis", async () => {
    if (mode === "ai") await renderAi();
  });
  const appRes = await window.taher.command("apps");
  apps = appRes.apps || [];
  window.taher.on("panel", async (payload) => {
    mode = payload.name;
    filter = "";
    query = "";
    selected = 0;
    if (mode === "start") renderStart();
    else if (mode === "spotlight") {
      spotResults = [];
      spotPreview = null;
      spotSource = "";
      refreshSpotlight();
    }
    else if (mode === "ai") {
      aiDraft = payload.extra?.prompt || "";
      aiError = "";
      await renderAi();
    }
    else if (mode === "alttab") {
      const res = await window.taher.command("windows");
      windows = res.windows || [];
      selected = Math.min(1, Math.max(0, windows.length - 1));
      renderAlt();
    } else if (mode === "settings") {
      const access = await window.taher.notificationAccess();
      state = { ...state, notificationAccess: access };
      openSettings();
    }
    else if (mode === "quick") renderQuick();
  });
  window.taher.on("helper-event", (msg) => {
    if (mode !== "alttab") return;
    if (msg.type === "alt-tab") {
      const list = visibleWindows();
      if (!list.length) return;
      selected = (selected + (msg.shift ? -1 : 1) + list.length) % list.length;
      renderAlt();
    }
    if (msg.type === "alt-key") {
      if (msg.key === "backspace") filter = filter.slice(0, -1);
      else filter += msg.key;
      selected = 0;
      renderAlt();
    }
    if (msg.type === "alt-up") activateSelected();
    if (msg.type === "alt-cancel") window.taher.closePanel();
  });
  window.taher.panelReady();
}

scrim.addEventListener("click", async (e) => {
  if (e.target === scrim) window.taher.closePanel();
  const result = e.target.closest("[data-index]");
  if (result) runResult(startResults()[Number(result.dataset.index)]);
  const spotHit = e.target.closest("[data-spot]");
  if (spotHit) runSpot(spotResults[Number(spotHit.dataset.spot)]);
  const aiPick = e.target.closest("[data-ai-pick]");
  if (aiPick) {
    aiProvider = aiPick.dataset.aiPick;
    aiError = "";
    await renderAi();
    return;
  }
  const aiDefault = e.target.closest("[data-ai-default]");
  if (aiDefault) {
    state.aiProvider = aiDefault.dataset.aiDefault;
    await window.taher.saveState({ aiProvider: state.aiProvider });
    await openSettings();
    return;
  }
  const jarvisClear = e.target.closest("[data-jarvis-clear]");
  if (jarvisClear) {
    await window.taher.jarvisClearSecret(jarvisClear.dataset.jarvisClear);
    await openSettings();
    return;
  }
  const aiClear = e.target.closest("[data-ai-clear]");
  if (aiClear) {
    await window.taher.aiClearKey(aiClear.dataset.aiClear);
    await openSettings();
    return;
  }
  if (e.target.id === "ai-send") {
    await sendAi();
    return;
  }
  if (e.target.id === "ai-clear") {
    await window.taher.aiClearHistory();
    await renderAi();
    return;
  }
  if (e.target.id === "open-viewer") {
    window.taher.openViewer();
    return;
  }
  if (e.target.id === "ai-settings") {
    mode = "settings";
    await openSettings();
    return;
  }
  const card = e.target.closest("[data-hwnd]");
  if (card) {
    await window.taher.command("activate", { hwnd: card.dataset.hwnd });
    window.taher.closePanel();
  }
  const theme = e.target.closest("[data-theme]");
  if (theme) {
    state = { ...state, theme: theme.dataset.theme === "light" ? "light" : "dark" };
    applyTheme();
    await window.taher.saveState({ theme: state.theme });
    renderSettings();
    return;
  }
  const widgetClear = e.target.closest("[data-widget-clear]");
  if (widgetClear) {
    await window.taher.widgetClearKey(widgetClear.dataset.widgetClear);
    await openSettings();
    return;
  }
  const bar = e.target.closest("[data-bar]");
  if (bar) {
    state = { ...state, bar: bar.dataset.bar };
    await window.taher.saveState({ bar: state.bar });
    renderSettings();
  }
  const wall = e.target.closest("[data-wall]");
  if (wall) {
    state = { ...state, wallpaper: wall.dataset.wall };
    await window.taher.saveState({ wallpaper: state.wallpaper });
    renderSettings();
  }
  const left = e.target.closest("[data-left]");
  if (left) {
    state.widgetsLeft = toggle(state.widgetsLeft || [], left.dataset.left);
    await window.taher.saveState({ widgetsLeft: state.widgetsLeft });
    renderSettings();
  }
  const right = e.target.closest("[data-right]");
  if (right) {
    state.widgetsRight = toggle(state.widgetsRight || [], right.dataset.right);
    await window.taher.saveState({ widgetsRight: state.widgetsRight });
    renderSettings();
  }
  if (e.target.id === "quit") window.taher.quit();
  if (e.target.id === "show-taskbar") {
    state.hideTaskbar = false;
    await window.taher.saveState({ hideTaskbar: false });
    renderSettings();
  }
  const open = e.target.closest("[data-open]");
  if (open) window.taher.command("open", { target: open.dataset.open });
});

scrim.addEventListener("change", async (e) => {
  if (e.target.id === "spot-shortcut") {
    const next = e.target.value.trim() || "Control+Space";
    state = { ...state, spotlightShortcut: next };
    await window.taher.saveState({ spotlightShortcut: next });
  }
  if (e.target.classList?.contains("jarvis-secret")) {
    const value = e.target.value.trim();
    if (value) await window.taher.jarvisSaveSecret(e.target.dataset.jarvisSecret, value);
    e.target.value = "";
    await openSettings();
    return;
  }
  if (e.target.id === "jarvis-webhook") {
    state.jarvisWebhookUrl = e.target.value.trim();
    await window.taher.saveState({ jarvisWebhookUrl: state.jarvisWebhookUrl });
    return;
  }
  if (e.target.id === "jarvis-inbox") {
    state.jarvisInboxUrl = e.target.value.trim();
    await window.taher.saveState({ jarvisInboxUrl: state.jarvisInboxUrl });
    return;
  }
  if (e.target.classList?.contains("ai-key")) {
    const key = e.target.value.trim();
    if (key) await window.taher.aiSaveKey(e.target.dataset.aiKey, key);
    e.target.value = "";
    await openSettings();
    return;
  }
  if (e.target.classList?.contains("widget-key")) {
    const key = e.target.value.trim();
    if (key) await window.taher.widgetSaveKey(e.target.dataset.widgetKey, key);
    e.target.value = "";
    await openSettings();
    return;
  }
  if (e.target.id === "weather-city") {
    state.weatherCity = e.target.value.trim();
    await window.taher.saveState({ weatherCity: state.weatherCity });
    return;
  }
  if (e.target.id === "stock-symbol") {
    state.stockSymbol = e.target.value.trim().toUpperCase();
    await window.taher.saveState({ stockSymbol: state.stockSymbol });
    return;
  }
  if (e.target.id === "desktop-url") {
    state.desktopUrl = e.target.value.trim();
    await window.taher.saveState({ desktopUrl: state.desktopUrl });
    return;
  }
  if (e.target.id === "spot-folders") {
    const folders = e.target.value.split(";").map((s) => s.trim()).filter(Boolean);
    state = { ...state, searchFolders: folders.length ? folders : ["Desktop", "Documents", "Downloads", "Pictures"] };
    await window.taher.saveState({ searchFolders: state.searchFolders });
  }
});

scrim.addEventListener("input", async (e) => {
  if (e.target.id === "widget-filter") {
    const groups = window.TaherWidgets.widgetFilterGroups(window.TaherWidgets.WIDGETS, e.target.value);
    const visible = new Map(groups.map((group) => [group.name, group]));
    document.querySelectorAll(".widget-group").forEach((groupEl) => {
      const group = visible.get(groupEl.dataset.group);
      const ids = new Set((group?.rows || []).map((row) => row.id));
      groupEl.hidden = !group || group.hidden;
      groupEl.querySelectorAll(".widget-row").forEach((row) => {
        const id = row.querySelector("[data-left]")?.dataset.left;
        row.hidden = !ids.has(id);
      });
    });
    return;
  }
  if (e.target.id === "q") {
    query = e.target.value;
    selected = 0;
    renderStart();
  }
  if (e.target.id === "spot") {
    query = e.target.value;
    selected = 0;
    refreshSpotlight();
  }
  if (e.target.id === "ai-interface") {
    state.aiInterface = e.target.checked;
    await window.taher.saveState({ aiInterface: state.aiInterface });
  }
  if (e.target.id === "hide") {
    state.hideTaskbar = e.target.checked;
    await window.taher.saveState({ hideTaskbar: state.hideTaskbar });
  }
  if (e.target.id === "notification-request") {
    const access = await window.taher.requestNotificationAccess();
    state = { ...state, notificationAccess: access };
    renderSettings();
    return;
  }
  if (e.target.id === "notification-settings") {
    await window.taher.command("open", { target: "ms-settings:privacy-notifications" });
    return;
  }
  if (e.target.id === "auto-start") {
    state.autoStart = e.target.checked;
    await window.taher.saveState({ autoStart: state.autoStart });
  }
  if (e.target.id === "volume") {
    await window.taher.command("volume", { value: Number(e.target.value) / 100 });
  }
  if (e.target.id === "brightness") {
    await window.taher.command("brightness", { value: Number(e.target.value) });
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") window.taher.closePanel();
  if (mode === "ai" && e.key === "Enter" && !e.shiftKey && e.target.id === "ai-prompt") {
    e.preventDefault();
    sendAi();
  }
  if (mode === "start" && e.key === "Enter") {
    e.preventDefault();
    runResult(startResults()[selected] || startResults()[0]);
  }
  if (mode === "start" && e.key === "ArrowDown") {
    selected += 1;
    renderStart();
  }
  if (mode === "spotlight" && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    if (!spotResults.length) return;
    selected = (selected + (e.key === "ArrowDown" ? 1 : -1) + spotResults.length) % spotResults.length;
    updateSpotPreview().then(() => renderSpotlight());
  }
  if (mode === "spotlight" && e.key === "Enter") {
    e.preventDefault();
    runSpot(spotResults[selected] || spotResults[0]);
  }
  if (mode === "alttab" && e.key === "Backspace") {
    filter = filter.slice(0, -1);
    selected = 0;
    renderAlt();
  }
  if (mode === "alttab" && e.key === "Tab") {
    e.preventDefault();
    const list = visibleWindows();
    if (list.length) selected = (selected + (e.shiftKey ? -1 : 1) + list.length) % list.length;
    renderAlt();
  }
  if (mode === "alttab" && e.key.length === 1 && !e.altKey && !e.ctrlKey && !e.metaKey) {
    filter += e.key.toLowerCase();
    selected = 0;
    renderAlt();
  }
});

boot();
