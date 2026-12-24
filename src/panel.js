const scrim = document.getElementById("scrim");
let state = null;
let mode = "start";
let apps = [];
let windows = [];
let filter = "";
let selected = 0;
let query = "";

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

function startResults() {
  const q = query.trim().toLowerCase();
  const out = [];
  const math = parseMath(query);
  if (math != null) out.push({ kind: "math", name: String(Math.round(math * 1000) / 1000), detail: "Calculator" });
  const cmd = parseCommand(query);
  if (cmd) out.push({ kind: cmd.kind, name: cmd.label, detail: "Command", ms: cmd.ms });
  const pool = [
    ...apps.map((a) => ({ kind: "app", name: a.name, detail: "App", target: a.target })),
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

function renderAlt() {
  const list = visibleWindows();
  if (!list.length) selected = 0;
  else selected = ((selected % list.length) + list.length) % list.length;
  scrim.style.placeItems = "center";
  scrim.innerHTML = `
    <div>
      <div class="filter-line">${filter ? `Filter: ${escapeHtml(filter)}` : "Type a letter or two of a window name"} · release Alt to switch</div>
      <div class="cards">
        ${list.map((w, i) => `
          <button class="win-card ${i === selected ? "active" : ""}" data-hwnd="${escapeHtml(w.hwnd)}" type="button">
            <b>${escapeHtml(w.title)}</b>
            <span>${escapeHtml(w.process || "Window")}</span>
          </button>`).join("") || `<div class="sheet">No windows match</div>`}
      </div>
    </div>`;
}

function renderSettings() {
  scrim.style.placeItems = "start center";
  const walls = ["system", "starry-night.jpg", "great-wave.jpg", "water-lilies.jpg", "irises.jpg"];
  const catalog = ["disk", "memory", "network", "cpu", "weather", "battery", "volume", "clock"];
  scrim.innerHTML = `
    <div class="sheet settings-grid">
      <h2>Taher</h2>
      <div class="date">Clean bar for this PC. Quitting always restores the Windows taskbar.</div>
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
        <div class="date">Left widgets</div>
        <div class="widget-edit">
          ${catalog.map((id) => `<button class="chip ${(state.widgetsLeft || []).includes(id) ? "on" : ""}" data-left="${id}" type="button">${id}</button>`).join("")}
        </div>
      </div>
      <div>
        <div class="date">Right widgets</div>
        <div class="widget-edit">
          ${catalog.map((id) => `<button class="chip ${(state.widgetsRight || []).includes(id) ? "on" : ""}" data-right="${id}" type="button">${id}</button>`).join("")}
        </div>
      </div>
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

async function boot() {
  const ready = await window.taher.ready();
  state = ready.state;
  applyPalette(ready.palette);
  const appRes = await window.taher.command("apps");
  apps = appRes.apps || [];
  window.taher.on("panel", async (payload) => {
    mode = payload.name;
    filter = "";
    query = "";
    selected = 0;
    if (mode === "start") renderStart();
    else if (mode === "alttab") {
      const res = await window.taher.command("windows");
      windows = res.windows || [];
      selected = Math.min(1, Math.max(0, windows.length - 1));
      renderAlt();
    } else if (mode === "settings") renderSettings();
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
  const card = e.target.closest("[data-hwnd]");
  if (card) {
    await window.taher.command("activate", { hwnd: card.dataset.hwnd });
    window.taher.closePanel();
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

scrim.addEventListener("input", async (e) => {
  if (e.target.id === "q") {
    query = e.target.value;
    selected = 0;
    renderStart();
  }
  if (e.target.id === "hide") {
    state.hideTaskbar = e.target.checked;
    await window.taher.saveState({ hideTaskbar: state.hideTaskbar });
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
  if (mode === "start" && e.key === "Enter") {
    e.preventDefault();
    runResult(startResults()[selected] || startResults()[0]);
  }
  if (mode === "start" && e.key === "ArrowDown") {
    selected += 1;
    renderStart();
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
