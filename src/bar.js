const $ = (id) => document.getElementById(id);

let state = null;
let stats = null;
let media = { playing: false };
let preview = false;
let panelOpen = false;
let closeTimer = null;
let openTimer = null;
let pillMode = "time";
let login = null;
let message = null;
let notePopTimer = null;

let widgetOpen = "";
let widgetHoverTimer = null;

function applyPalette(palette) {
  if (!palette) return;
  const root = document.documentElement;
  if (palette.panel) root.style.setProperty("--panel", palette.panel);
  if (palette.pill) root.style.setProperty("--pill", palette.pill);
  if (palette.accent) root.style.setProperty("--accent", palette.accent);
  if (palette.text) root.style.setProperty("--text", palette.text);
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function displayName() {
  const raw = String(state?.name || "").trim();
  if (!raw || /^(ubuntu|root|user|admin)$/i.test(raw)) return "";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function greetLine() {
  const name = displayName();
  return name ? `${greeting()}, ${name}` : greeting();
}

function fmtTime(d = new Date()) {
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function upcomingEvent() {
  const now = Date.now();
  return (state.events || []).find((ev) => {
    const at = new Date(ev.at).getTime();
    return at - now <= 30 * 60000 && at - now > -5 * 60000;
  });
}

function renderPill() {
  const pill = $("pill");
  pill.classList.toggle("playing", !!media.playing || !!media.title);
  const event = upcomingEvent();
  if (login && login.until > Date.now()) {
    pillMode = "code";
    const left = Math.max(0, Math.ceil((login.until - Date.now()) / 1000));
    const groups = window.TaherLoginCode.groupLoginCode(login.code);
    const tiles = groups.map((group) => [...group].map((digit) => `<span class="code-digit">${digit}</span>`).join("")).join(`<span class="code-gap" aria-hidden="true"></span>`);
    pill.innerHTML = `
      <span class="code-head">
        <span class="code-key" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none"><circle cx="6" cy="8" r="2.4" stroke="currentColor" stroke-width="1.5"/><path d="M8.2 8H14M12.2 8v2.1M10.4 8v1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></span>
        <span class="code-titles"><b>Login code</b><small>${escapeHtml(login.source || "Notification")}</small></span>
        <button class="code-copy" data-copy-code type="button">${login.copied ? `<span class="code-check" aria-hidden="true">✓</span>Copied` : "Copy"}</button>
      </span>
      <span class="code-digits" data-copy-code>${tiles}</span>
      <span class="code-count">${left}s</span>`;
    pill.classList.add("code-open");
    document.body.classList.add("code-open");
    fitBar();
    return;
  }
  pill.classList.remove("code-open");
  document.body.classList.remove("code-open");
  if (login && login.until <= Date.now()) {
    login = null;
    if (!panelOpen && !widgetOpen && $("note-pop").hidden) window.taher.setExpanded(false);
  }
  if (message && message.until > Date.now()) {
    pillMode = "message";
    pill.innerHTML = `<span>${escapeHtml(message.from)}</span><span class="muted">${escapeHtml(message.body)}</span>`;
    return;
  }
  if (state.timerEnds > Date.now()) {
    pillMode = "timer";
    pill.innerHTML = `<span class="muted">Timer</span><span class="time">${remain(state.timerEnds)}</span>`;
    return;
  }
  if (state.focusEnds > Date.now()) {
    pillMode = "focus";
    pill.innerHTML = `<span class="muted">Focus</span><span class="time">${remain(state.focusEnds)}</span>`;
    return;
  }
  if (event) {
    pillMode = "event";
    pill.innerHTML = `<span>${escapeHtml(event.title)}</span><span class="muted">${escapeHtml(event.time)}</span>`;
    return;
  }
  if (media.playing && media.title) {
    pillMode = "media";
    pill.innerHTML = `
      <span class="art-dot" style="width:22px;height:22px;border-radius:6px;background:linear-gradient(145deg,#d7c4a3,#6d7f99)"></span>
      <span class="meta"><span>${escapeHtml(media.title)}</span><small>${escapeHtml(media.artist || "")}</small></span>
      <span class="controls">
        <button class="icon-btn" data-media="prev" type="button">⏮</button>
        <button class="icon-btn" data-media="playpause" type="button">${media.playing ? "❚❚" : "▶"}</button>
        <button class="icon-btn" data-media="next" type="button">⏭</button>
      </span>`;
    return;
  }
  pillMode = "time";
  pill.innerHTML = `<span class="time">${fmtTime()}</span>`;
}

function remain(ends) {
  const s = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
  const m = Math.floor(s / 60);
  const r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
}

const icons = {
  disk: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="2" stroke="#7eb6ff" stroke-width="1.5"/><path d="M2 10.5h12" stroke="#7eb6ff" stroke-width="1.5"/><circle cx="11.2" cy="12" r="0.8" fill="#7eb6ff"/></svg>`,
  memory: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.5" y="4" width="11" height="8" rx="1.5" stroke="#d8b4fe" stroke-width="1.5"/><path d="M5 4V2.8M8 4V2.8M11 4V2.8M5 13.2V12M8 13.2V12M11 13.2V12" stroke="#d8b4fe" stroke-width="1.4"/></svg>`,
  network: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 10.5c2.2-2.4 7.8-2.4 10 0" stroke="#93c5fd" stroke-width="1.5" stroke-linecap="round"/><path d="M5 12.4c1.3-1.3 4.7-1.3 6 0" stroke="#93c5fd" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="13.6" r="0.9" fill="#93c5fd"/></svg>`,
  cpu: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.5" stroke="#f9a8d4" stroke-width="1.5"/><path d="M6.5 2.5v1.5M9.5 2.5v1.5M6.5 12v1.5M9.5 12v1.5M2.5 6.5H4M2.5 9.5H4M12 6.5h1.5M12 9.5h1.5" stroke="#f9a8d4" stroke-width="1.4"/></svg>`,
  battery: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="1.8" y="5" width="10.5" height="6" rx="1.4" stroke="#86efac" stroke-width="1.5"/><path d="M13.2 7v2" stroke="#86efac" stroke-width="1.5" stroke-linecap="round"/><rect x="3.2" y="6.4" width="6.4" height="3.2" rx="0.6" fill="#4ade80"/></svg>`,
  weather: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="3.1" fill="#f2c14e"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" stroke="#f2c14e" stroke-width="1.3" stroke-linecap="round"/></svg>`,
  volume: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 6.2h2.1L8 3.8v8.4L5.1 9.8H3V6.2z" fill="#e8eef8"/><path d="M10 6.2c.8.7.8 2.9 0 3.6" stroke="#e8eef8" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  clock: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.2" stroke="#e8eef8" stroke-width="1.5"/><path d="M8 5.2V8l2 1.3" stroke="#e8eef8" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  start: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.2" y="2.2" width="5" height="5" rx="1.1" fill="#f7f9fc"/><rect x="8.8" y="2.2" width="5" height="5" rx="1.1" fill="#f7f9fc"/><rect x="2.2" y="8.8" width="5" height="5" rx="1.1" fill="#f7f9fc"/><rect x="8.8" y="8.8" width="5" height="5" rx="1.1" fill="#f7f9fc"/></svg>`,
  more: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="4" cy="8" r="1.3" fill="#f7f9fc"/><circle cx="8" cy="8" r="1.3" fill="#f7f9fc"/><circle cx="12" cy="8" r="1.3" fill="#f7f9fc"/></svg>`,
  widget: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.4" y="2.4" width="11.2" height="11.2" rx="3" stroke="#d7e2f2" stroke-width="1.5"/><circle cx="8" cy="8" r="1.7" fill="#d7e2f2"/></svg>`,
  instagram: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.3" y="2.3" width="11.4" height="11.4" rx="3.4" stroke="#f0a3c2" stroke-width="1.5"/><circle cx="8" cy="8" r="2.6" stroke="#f0a3c2" stroke-width="1.5"/><circle cx="11.2" cy="4.8" r="0.7" fill="#f0a3c2"/></svg>`,
  youtube: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="1.8" y="3.6" width="12.4" height="8.8" rx="2.4" stroke="#f07171" stroke-width="1.5"/><path d="M6.6 6.2v3.6L10.2 8 6.6 6.2z" fill="#f07171"/></svg>`,
  github: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8.2" r="5.2" stroke="#d7e2f2" stroke-width="1.5"/><path d="M5.4 12.2c.4-1.3 1.3-2 2.6-2s2.2.7 2.6 2" stroke="#d7e2f2" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  gmail: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2" y="3.6" width="12" height="8.8" rx="1.6" stroke="#f0b4b4" stroke-width="1.5"/><path d="M2.6 4.4 8 8.4l5.4-4" stroke="#f0b4b4" stroke-width="1.4" fill="none"/></svg>`,
  stripe: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.2" y="3.4" width="11.6" height="9.2" rx="2" stroke="#9db7ff" stroke-width="1.5"/><path d="M4.4 8h7.2" stroke="#9db7ff" stroke-width="1.5" stroke-linecap="round"/></svg>`
};

function meter(value) {
  const n = Math.max(0, Math.min(100, Number(value) || 0));
  return `<span class="bar"><i style="width:${n}%"></i></span>`;
}

function widgetLabel(id) {
  const icon = icons[id] || icons[id === "network" ? "network" : ""] || icons.widget;
  const label = window.TaherWidgetView ? window.TaherWidgetView.pillLabel(id, state || {}) : id;
  return `${icon}${label}`;
}

function applyTheme() {
  const light = state?.theme === "light";
  document.body.classList.toggle("theme-light", light);
  document.body.classList.toggle("theme-dark", !light);
}

async function openWidget(id) {
  if ((login && login.until > Date.now()) || !$("note-pop").hidden) return;
  if (!id) return;
  widgetOpen = id;
  setOpen(false);
  $("widget-panel").classList.add("open");
  document.body.classList.add("widget-open");
  window.taher.setExpanded(true);
  // Keep the expanded window interactive so moving off the panel can close it.
  // Click-through would otherwise swallow the leave gesture.
  window.taher.setIgnore(false);
  $("widget-panel").innerHTML = window.TaherWidgetView.panelHtml(id, state);
  await window.TaherWidgetView.refreshLocal();
  await window.TaherWidgetView.ensurePublic(id, state);
  if (id === "ai" && window.taher.aiStatus) window.TaherWidgetView.setAiStatus(await window.taher.aiStatus());
  if (widgetOpen === id) $("widget-panel").innerHTML = window.TaherWidgetView.panelHtml(id, state);
}

function closeWidget() {
  clearTimeout(widgetCloseTimer);
  widgetOpen = "";
  $("widget-panel").classList.remove("open");
  document.body.classList.remove("widget-open");
  if (!panelOpen && !(login && login.until > Date.now()) && $("note-pop").hidden) window.taher.setExpanded(false);
}

const appIcons = {
  explorer: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6.2h5.1l1.3 1.5H17v7.6a1.4 1.4 0 0 1-1.4 1.4H4.4A1.4 1.4 0 0 1 3 15.3V6.2z" fill="#f5c451"/><path d="M3 5.2A1.4 1.4 0 0 1 4.4 3.8h3.3L9 5.4H4.4A1.4 1.4 0 0 0 3 6.8V5.2z" fill="#ffe08a"/></svg>`,
  browser: `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.2" fill="#3b82f6"/><path d="M3.2 10h13.6M10 2.8c2.2 2.2 2.2 12.2 0 14.4M10 2.8C7.8 5 7.8 15 10 17.2" stroke="#dbeafe" stroke-width="1.2" fill="none"/></svg>`,
  terminal: `<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.4" y="3.4" width="15.2" height="13.2" rx="2.2" fill="#1f2937" stroke="#94a3b8" stroke-width="1.2"/><path d="M5.4 7.4 8 10l-2.6 2.6M9.4 13.2h5" stroke="#86efac" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  mail: `<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.6" y="4.4" width="14.8" height="11.2" rx="2" fill="#60a5fa"/><path d="M3.4 5.6 10 10.6l6.6-5" stroke="#eff6ff" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>`,
  settings: `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="2.3" fill="#e5e7eb"/><path d="M10 2.8v2.1M10 15.1v2.1M2.8 10h2.1M15.1 10h2.1M4.9 4.9l1.5 1.5M13.6 13.6l1.5 1.5M15.1 4.9l-1.5 1.5M6.4 13.6l-1.5 1.5" stroke="#e5e7eb" stroke-width="1.5" stroke-linecap="round"/></svg>`
};

const pinnedApps = [
  { id: "explorer", name: "File Explorer", target: "explorer" },
  { id: "browser", name: "Browser", target: "msedge" },
  { id: "terminal", name: "Terminal", target: "wt" },
  { id: "mail", name: "Mail", target: "outlookmail:" },
  { id: "settings", name: "Settings", target: "ms-settings:" }
];

let openWindows = [];

function appMark(win) {
  if (win.icon) return `<img class="app-ico" alt="" src="${escapeHtml(win.icon)}" />`;
  const name = String(win.process || win.title || "?").replace(/\.exe$/i, "");
  const letter = (name[0] || "?").toUpperCase();
  return `<span class="app-letter">${escapeHtml(letter)}</span>`;
}

function appRow() {
  const row = document.createElement("div");
  row.className = "pill apps hit";
  row.title = "Open apps";
  row.dataset.tray = "1";
  if (!openWindows.length) {
    row.innerHTML = `<span class="app-empty">No open apps</span>`;
    return row;
  }
  row.innerHTML = openWindows.slice(0, 8).map((win) => `
    <button class="app-icon ${win.foreground ? "active" : ""}" data-hwnd="${escapeHtml(win.hwnd)}" type="button" title="${escapeHtml(win.title || win.process || "App")}">${appMark(win)}</button>
  `).join("");
  return row;
}

async function refreshWindows() {
  const res = await window.taher.command("windows");
  const next = res.windows || [];
  const same = next.length === openWindows.length && next.every((win, i) => win.hwnd === openWindows[i]?.hwnd && !!win.foreground === !!openWindows[i]?.foreground && win.title === openWindows[i]?.title);
  openWindows = next;
  if (same) return;
  const tray = document.querySelector("[data-tray]");
  if (tray) tray.replaceWith(appRow());
  fitBar();
}

function renderWidgets() {
  const paint = (el, ids) => {
    el.innerHTML = ids.map((id) => `<button class="pill hit ${id}" data-widget="${id}" type="button">${widgetLabel(id)}</button>`).join("");
  };
  paint($("left"), state.widgetsLeft || []);
  const rightIds = (state.widgetsRight || []).filter((id) => !(id === "clock" && (state.widgetsRight || []).includes("weather")));
  paint($("right"), rightIds);
  for (const el of [...$("left").children, ...$("right").children]) {
    const id = el.dataset.widget;
    if (id) el.title = window.TaherWidgets?.widgetById(id)?.name || id;
  }
  if (widgetOpen) $("widget-panel").innerHTML = window.TaherWidgetView.panelHtml(widgetOpen, state);
  $("right").appendChild(appRow());
  const start = document.createElement("button");
  start.className = "pill hit icon-only";
  start.type = "button";
  start.dataset.action = "start";
  start.title = "Start search";
  start.innerHTML = icons.start;
  $("right").appendChild(start);
  const spot = document.createElement("button");
  spot.className = "pill hit icon-only";
  spot.type = "button";
  spot.dataset.action = "spotlight";
  spot.title = "Spotlight search";
  spot.innerHTML = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="4.2" stroke="#f7f9fc" stroke-width="1.5"/><path d="M10.2 10.2 13.4 13.4" stroke="#f7f9fc" stroke-width="1.5" stroke-linecap="round"/></svg>`;
  $("right").appendChild(spot);
  const aiBtn = document.createElement("button");
  aiBtn.className = "pill hit icon-only";
  aiBtn.type = "button";
  aiBtn.dataset.action = "ai";
  aiBtn.title = "AI";
  aiBtn.innerHTML = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 2.2 9.1 5.6 12.6 6.7 9.1 7.8 8 11.2 6.9 7.8 3.4 6.7 6.9 5.6 8 2.2z" fill="#f7f9fc"/><path d="M12.4 10.2 13 12l1.8.6L13 13.2 12.4 15 11.8 13.2 10 12.6 11.8 12 12.4 10.2z" fill="#c4b5fd"/></svg>`;
  $("right").appendChild(aiBtn);
  const desk = document.createElement("button");
  desk.className = "pill hit icon-only";
  desk.type = "button";
  desk.dataset.action = "viewer";
  desk.title = "Jarvis desktop";
  desk.innerHTML = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.2" y="3" width="11.6" height="8" rx="1.4" stroke="#f7f9fc" stroke-width="1.4"/><path d="M6 13.2h4M8 11v2.2" stroke="#f7f9fc" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  $("right").appendChild(desk);
  const gear = document.createElement("button");
  gear.className = "pill hit icon-only";
  gear.type = "button";
  gear.dataset.action = "settings";
  gear.title = "Settings";
  gear.innerHTML = icons.more;
  $("right").appendChild(gear);
  fitBar();
}

function clusterKids(el) {
  return [...el.children].filter((kid) => !kid.hidden);
}

function clusterOverflow(el) {
  const box = el.getBoundingClientRect();
  const kids = clusterKids(el);
  if (!kids.length) return false;
  const first = kids[0].getBoundingClientRect();
  const last = kids[kids.length - 1].getBoundingClientRect();
  // flex-end spills past the start edge. scrollWidth does not grow for that spill,
  // so a left clip has to be measured from the pill boxes themselves.
  if (first.left < box.left - 0.5 || last.right > box.right + 0.5) return true;
  // The window can extend past the screen. A pill that crosses either screen edge is clipped.
  if (first.left < 8 || last.right > window.innerWidth - 8) return true;
  const center = $("pill")?.getBoundingClientRect();
  if (!center) return false;
  if (el.id === "left" && last.right > center.left - 8) return true;
  if (el.id === "right" && first.left < center.right + 8) return true;
  return false;
}

function hideRank(el) {
  const id = el.dataset.widget;
  if (!id) return 0;
  const item = window.TaherWidgets?.widgetById(id);
  if (item?.source === "account") return 3;
  if (id === "weather" || id === "battery" || id === "volume" || id === "clock") return 1;
  return 2;
}

function fitBar() {
  const left = $("left");
  const right = $("right");
  if (!left || !right) return;
  for (const el of [...left.children, ...right.children]) el.hidden = false;
  document.body.classList.remove("bar-compact", "bar-short", "bar-icons");
  const crowded = () => clusterOverflow(left) || clusterOverflow(right);
  // Keep every enabled widget. Tighten spacing, then shorten labels, then
  // switch widget pills to icons before any widget is hidden.
  if (crowded()) document.body.classList.add("bar-compact");
  if (crowded()) document.body.classList.add("bar-short");
  if (crowded()) document.body.classList.add("bar-icons");
  while (crowded()) {
    const candidates = [...clusterKids(left), ...clusterKids(right)]
      .filter((el) => hideRank(el) > 0)
      .sort((a, b) => hideRank(b) - hideRank(a));
    const next = candidates[0];
    if (!next) break;
    next.hidden = true;
  }
}

function renderPanel() {
  const panel = $("panel");
  const now = new Date();
  const todos = state.todos || [];
  const notes = state.notifications || [];
  const stash = state.stash || [];
  const dateLine = now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  const next = (state.events || [])[0];
  const subtitle = next ? `${dateLine} · ${next.title} at ${next.time}` : dateLine;
  const progress = media.duration > 0 ? Math.round((media.position / media.duration) * 100) : (media.playing ? 42 : 0);
  panel.innerHTML = `
    <header>
      <div>
        <div class="greet">${escapeHtml(greetLine())}</div>
        <div class="date">${escapeHtml(subtitle)}</div>
      </div>
      <div class="clock">${fmtTime(now)}</div>
    </header>
    <div class="now">
      <div class="art"></div>
      <div>
        <h3>${escapeHtml(media.title || "Nothing playing")}</h3>
        <p>${escapeHtml(media.artist || "Start something in any player")}</p>
        <div class="progress"><i style="width:${progress}%"></i></div>
      </div>
      <div class="transport">
        <button class="icon-btn" data-media="prev" type="button" aria-label="Previous">⏮</button>
        <button class="icon-btn" data-media="playpause" type="button" aria-label="Play or pause">${media.playing ? "❚❚" : "▶"}</button>
        <button class="icon-btn" data-media="next" type="button" aria-label="Next">⏭</button>
      </div>
    </div>
    <div class="pair">
      <div class="card action" data-timer="${state.timerEnds > Date.now() ? 0 : 10}">
        <h4><span class="label">Timer</span></h4>
        <div class="big">${state.timerEnds > Date.now() ? remain(state.timerEnds) : "Start one"}</div>
      </div>
      <div class="card action" data-focus="${state.focusEnds > Date.now() ? 0 : 25}">
        <h4><span class="label">Focus</span></h4>
        <div class="big">${state.focusEnds > Date.now() ? remain(state.focusEnds) : "Start a session"}</div>
      </div>
    </div>
    <div class="card">
      <h4><span class="label">Stash</span><span>${stash.length ? stash.length + " items" : ""}</span></h4>
      ${stash.length ? stash.map((f) => `<div class="stash-item"><button class="chip" data-open-stash="${escapeHtml(f.path)}" type="button">${escapeHtml(f.name)}</button><button class="chip" data-unstash="${escapeHtml(f.path)}" type="button">Remove</button></div>`).join("") : `<div class="stash-empty">Drop a file on the center pill</div>`}
    </div>
    <div class="card action" data-layout="${state.bar === "bottom" ? "top" : "bottom"}">
      <h4><span class="label">Layout</span></h4>
      <div class="stash-empty">${state.bar === "bottom" ? "Bar on the bottom" : "Bar on the top"}</div>
    </div>
    <div class="pair">
      <div class="card">
        <h4><span class="label">To do</span></h4>
        ${todos.map((t) => `<div class="todo ${t.done ? "done" : ""}"><button data-todo="${t.id}" type="button">${escapeHtml(t.text)}</button></div>`).join("")}
      </div>
      <div class="card">
        <h4><span class="label">Notifications</span><span>${notes.length}</span></h4>
        ${notes.length ? notes.map((n) => `<div class="note-line"><span><b>${escapeHtml(n.title || n.app || "Notification")}</b><small>${escapeHtml(n.body || n.app || "")}</small></span><span>${escapeHtml(n.time || "")}</span></div>`).join("") : `<div class="date">No notifications.</div>`}
      </div>
    </div>
    <div class="card">
      <h4><span class="label">Today</span></h4>
      <div class="week" id="week"></div>
      ${(state.events || []).slice(0, 3).map((e) => `<div class="event"><span>${escapeHtml(e.time)}</span><span>${escapeHtml(e.title)}</span></div>`).join("")}
      <input class="add" id="add" placeholder="Add to today: Dentist 3pm, or a thing to do" />
    </div>
  `;
  renderWeek();
}

function renderWeek() {
  const week = $("week");
  if (!week) return;
  const now = new Date();
  const start = new Date(now);
  start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  week.innerHTML = names.map((name, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const today = d.toDateString() === now.toDateString();
    return `<div class="day ${today ? "today" : ""}">${name}<b>${d.getDate()}</b></div>`;
  }).join("");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}

function setOpen(on) {
  if (on && ((login && login.until > Date.now()) || !$("note-pop").hidden)) return;
  if (on) closeWidget();
  panelOpen = on;
  $("panel").classList.toggle("open", on);
  document.body.classList.toggle("panel-open", on);
  $("hint").classList.remove("show");
  // A widget panel uses the same tall window. Do not collapse it while that panel is open.
  if (on || (!widgetOpen && !login && $("note-pop").hidden)) window.taher.setExpanded(on);
  if (on) renderPanel();
}

function scheduleOpen() {
  if ((login && login.until > Date.now()) || !$("note-pop").hidden) return;
  clearTimeout(closeTimer);
  openTimer = setTimeout(() => setOpen(true), 140);
}
function scheduleClose() {
  clearTimeout(openTimer);
  closeTimer = setTimeout(() => setOpen(false), 280);
}

function previewMedia(next) {
  if (!preview || next?.title) return next || { playing: false };
  // Linux preview has no Windows media session. Show an original sample track
  // in the panel so the now-playing row can be compared with the reference.
  return {
    playing: false,
    title: "Night Train",
    artist: "Harbor Lights",
    album: "Late Water",
    position: 74,
    duration: 188
  };
}

async function refreshLive() {
  stats = await window.taher.command("stats");
  if (window.TaherWidgetView) {
    await window.TaherWidgetView.refreshLocal();
    const ids = [...(state.widgetsLeft || []), ...(state.widgetsRight || [])];
    if (ids.some((id) => id === "weather" || String(id).startsWith("weather"))) {
      await window.TaherWidgetView.ensurePublic("weather", state);
    }
  }
  media = previewMedia(await window.taher.command("media"));
  const dragging = document.activeElement?.classList?.contains("widget-range");
  if (!dragging) renderWidgets();
  await refreshWindows();
  renderPill();
  if (panelOpen) renderPanel();
}

async function boot() {
  const ready = await window.taher.ready();
  state = ready.state;
  preview = ready.platform !== "win32";
  applyPalette(ready.palette);
  applyTheme();
  document.body.classList.toggle("bar-bottom", state.bar === "bottom");
  renderWidgets();
  renderPill();
  // After sign-in the bar should be what he sees. Skip the quit hint on that launch.
  if (!ready.startup?.openedAtLogin) {
    $("hint").classList.add("show");
    setTimeout(() => $("hint").classList.remove("show"), 6000);
  }

  window.taher.on("notification", (payload) => showIncomingNotification(payload));

  window.taher.on("pill-message", (msg) => {
    message = {
      from: msg.from || "Taher",
      body: msg.body || "",
      until: Date.now() + Math.max(3, Number(msg.seconds) || 8) * 1000
    };
    renderPill();
  });

  window.taher.on("close-widget", () => {
    closeWidget();
    hideNotePop();
    if (login) {
      login = null;
      renderPill();
    }
  });

  window.taher.on("state", (next) => {
    state = { ...state, ...next };
    applyPalette(next.palette);
    applyTheme();
    document.body.classList.toggle("bar-bottom", state.bar === "bottom");
    // A panel for a widget that was just removed would otherwise stay open,
    // including after Settings closes and the pointer is already off the bar.
    if (widgetOpen && !window.TaherWidgets.widgetPlaced(widgetOpen, state)) closeWidget();
    renderWidgets();
    renderPill();
    if (panelOpen) renderPanel();
  });

  window.addEventListener("resize", fitBar);

  setInterval(() => {
    renderPill();
    fitBar();
    if (panelOpen) {
      const clock = document.querySelector(".panel .clock");
      if (clock) clock.textContent = fmtTime();
    }
  }, 1000);
  setInterval(refreshLive, 4000);
  refreshLive();
}

let widgetCloseTimer = null;
function scheduleWidgetClose() {
  clearTimeout(widgetCloseTimer);
  widgetCloseTimer = setTimeout(() => closeWidget(), 280);
}

document.addEventListener("mousemove", (e) => {
  const hit = e.target.closest(".hit");
  if (widgetOpen) {
    window.taher.setIgnore(false);
    if (hit) clearTimeout(widgetCloseTimer);
    else scheduleWidgetClose();
    return;
  }
  if (!panelOpen) return;
  window.taher.setIgnore(!hit);
  // The expanded window can miss mouseleave while clicks pass through empty space.
  // Close the day panel once the pointer is no longer over the bar or the panel.
  if (hit) clearTimeout(closeTimer);
  else scheduleClose();
});
document.addEventListener("mouseleave", () => {
  if (panelOpen) window.taher.setIgnore(true);
});

document.body.addEventListener("mouseover", (e) => {
  const widget = e.target.closest("[data-widget]");
  if (!widget) return;
  if ((login && login.until > Date.now()) || !$("note-pop").hidden) return;
  clearTimeout(widgetHoverTimer);
  widgetHoverTimer = setTimeout(() => openWidget(widget.dataset.widget), 220);
});
document.body.addEventListener("mouseout", (e) => {
  if (e.target.closest("[data-widget]")) clearTimeout(widgetHoverTimer);
});

$("pill").addEventListener("mouseenter", scheduleOpen);
$("panel").addEventListener("mouseenter", () => { clearTimeout(closeTimer); });
$("shell").addEventListener("mouseleave", () => {
  if (!widgetOpen) scheduleClose();
});
$("pill").addEventListener("click", () => {
  if (pillMode === "code" || pillMode === "media") return;
  setOpen(!panelOpen);
});

$("pill").addEventListener("click", async (e) => {
  const mediaBtn = e.target.closest("[data-media]");
  if (mediaBtn) {
    e.stopPropagation();
    media = await window.taher.command("media-control", { action: mediaBtn.dataset.media });
    renderPill();
    return;
  }
  if (pillMode === "code" && login && e.target.closest("[data-copy-code]")) {
    e.stopPropagation();
    await copyLoginCode();
  }
});

async function copyLoginCode() {
  if (!login) return;
  try { await navigator.clipboard.writeText(login.code); } catch { /* clipboard may be blocked */ }
  login.copied = true;
  renderPill();
}

function showIncomingNotification(payload) {
  const note = payload?.note;
  if (!note) return;
  clearTimeout(openTimer);
  clearTimeout(widgetHoverTimer);
  closeWidget();
  if (panelOpen) setOpen(false);
  if (payload.code) {
    login = {
      code: payload.code,
      source: note.app || note.title || "Notification",
      until: Date.now() + Math.max(8, Number(payload.seconds) || 30) * 1000,
      copied: false
    };
    hideNotePop();
    window.taher.setExpanded(true);
    window.taher.setIgnore(false);
    renderPill();
    return;
  }
  const pop = $("note-pop");
  pop.hidden = false;
  pop.innerHTML = `
    <div class="note-app"><img class="note-mark mark-on-dark" src="../assets/mark-on-dark.svg" alt="" /><img class="note-mark mark-on-light" src="../assets/mark.svg" alt="" /><span>${escapeHtml(note.app || "Windows")}</span></div>
    <b>${escapeHtml(note.title || note.app || "Notification")}</b>
    <p>${escapeHtml(note.body || "")}</p>`;
  document.body.classList.add("note-open");
  window.taher.setExpanded(true);
  window.taher.setIgnore(false);
  clearTimeout(notePopTimer);
  notePopTimer = setTimeout(hideNotePop, Math.max(3, Number(payload.seconds) || 6) * 1000);
}

function hideNotePop() {
  clearTimeout(notePopTimer);
  const pop = $("note-pop");
  if (pop) {
    pop.hidden = true;
    pop.innerHTML = "";
  }
  document.body.classList.remove("note-open");
  if (!panelOpen && !widgetOpen && !(login && login.until > Date.now())) window.taher.setExpanded(false);
}

$("pill").addEventListener("dragover", (e) => {
  e.preventDefault();
  $("pill").classList.add("drop");
});
$("pill").addEventListener("dragleave", () => $("pill").classList.remove("drop"));
$("pill").addEventListener("drop", async (e) => {
  e.preventDefault();
  $("pill").classList.remove("drop");
  const files = [...(e.dataTransfer?.files || [])].map((f) => ({ name: f.name, path: f.path || f.name }));
  if (!files.length) return;
  state.stash = [...files, ...(state.stash || [])].slice(0, 12);
  await window.taher.saveState({ stash: state.stash });
  setOpen(true);
});

document.body.addEventListener("click", async (e) => {
  const widget = e.target.closest("[data-widget]");
  if (widget) {
    openWidget(widget.dataset.widget);
    return;
  }
  if (!e.target.closest("#widget-panel") && widgetOpen) closeWidget();

  const launch = e.target.closest("[data-launch]");
  if (launch) {
    window.taher.command("launch", { target: launch.dataset.launch });
    return;
  }
  const openApp = e.target.closest("[data-hwnd]");
  if (openApp) {
    await window.taher.command("activate", { hwnd: openApp.dataset.hwnd });
    await refreshWindows();
    return;
  }
  const toggleBtn = e.target.closest("[data-toggle]");
  if (toggleBtn) {
    const result = await window.taher.command("toggle", { name: toggleBtn.dataset.toggle, value: toggleBtn.dataset.on === "1" });
    await window.TaherWidgetView.refreshLocal();
    if (widgetOpen) $("widget-panel").innerHTML = window.TaherWidgetView.panelHtml(widgetOpen, state);
    if (result && result.ok === false && widgetOpen) {
      const note = document.createElement("p");
      note.className = "date";
      note.textContent = result.error || "Windows did not change that setting.";
      $("widget-panel").appendChild(note);
    }
    return;
  }
  const muteBtn = e.target.closest("[data-mute]");
  if (muteBtn) {
    await window.taher.command("mute", { value: muteBtn.dataset.mute === "1" });
    await window.TaherWidgetView.refreshLocal();
    if (widgetOpen) $("widget-panel").innerHTML = window.TaherWidgetView.panelHtml(widgetOpen, state);
    renderWidgets();
    return;
  }
  const stashOpen = e.target.closest("[data-open-stash]");
  if (stashOpen) {
    await window.taher.openPath(stashOpen.dataset.openStash);
    return;
  }

  const themeBtn = e.target.closest("[data-theme]");
  if (themeBtn) {
    state.theme = themeBtn.dataset.theme === "light" ? "light" : "dark";
    applyTheme();
    await window.taher.saveState({ theme: state.theme });
    if (widgetOpen) $("widget-panel").innerHTML = window.TaherWidgetView.panelHtml(widgetOpen, state);
    return;
  }
  const stopwatchBtn = e.target.closest("[data-stopwatch]");
  if (stopwatchBtn) {
    window.TaherWidgetView.stopwatchAction(stopwatchBtn.dataset.stopwatch);
    if (widgetOpen) $("widget-panel").innerHTML = window.TaherWidgetView.panelHtml(widgetOpen, state);
    return;
  }
  const awakeBtn = e.target.closest("[data-awake]");
  if (awakeBtn) {
    await window.taher.widgetAwake(awakeBtn.dataset.awake === "1");
    await window.TaherWidgetView.refreshLocal();
    if (widgetOpen) $("widget-panel").innerHTML = window.TaherWidgetView.panelHtml(widgetOpen, state);
    return;
  }
  if (e.target.id === "save-notes") {
    const notes = $("widget-notes")?.value || "";
    state.notes = notes;
    await window.taher.saveState({ notes });
    return;
  }
  const openPanelBtn = e.target.closest("[data-open-panel]");
  if (openPanelBtn) {
    window.taher.openPanel(openPanelBtn.dataset.openPanel);
    return;
  }
  const action = e.target.closest("[data-action]");
  if (action?.dataset.action === "start") window.taher.openPanel("start");
  if (action?.dataset.action === "spotlight") window.taher.openPanel("spotlight");
  if (action?.dataset.action === "ai") window.taher.openPanel("ai");
  if (action?.dataset.action === "viewer") window.taher.openViewer();
  if (action?.dataset.action === "settings") window.taher.openPanel("settings");

  const mediaBtn = e.target.closest("[data-media]");
  if (mediaBtn && e.target.closest("#panel")) {
    media = await window.taher.command("media-control", { action: mediaBtn.dataset.media });
    renderPanel();
  }
  const layout = e.target.closest("[data-layout]");
  if (layout) {
    state.bar = layout.dataset.layout;
    document.body.classList.toggle("bar-bottom", state.bar === "bottom");
    await window.taher.saveState({ bar: state.bar });
    renderPanel();
    return;
  }
  const timer = e.target.closest("[data-timer]");
  if (timer && !e.target.closest("[data-todo], [data-unstash], [data-media]")) {
    const min = Number(timer.dataset.timer);
    state.timerEnds = min ? Date.now() + min * 60000 : 0;
    await window.taher.saveState({ timerEnds: state.timerEnds });
    renderPanel();
    renderPill();
  }
  const focus = e.target.closest("[data-focus]");
  if (focus && !e.target.closest("[data-todo], [data-unstash], [data-media]")) {
    const min = Number(focus.dataset.focus);
    state.focusEnds = min ? Date.now() + min * 60000 : 0;
    await window.taher.saveState({ focusEnds: state.focusEnds });
    renderPanel();
    renderPill();
  }
  const todo = e.target.closest("[data-todo]");
  if (todo) {
    state.todos = state.todos.map((t) => t.id === todo.dataset.todo ? { ...t, done: !t.done } : t);
    await window.taher.saveState({ todos: state.todos });
    renderPanel();
  }
  const unstash = e.target.closest("[data-unstash]");
  if (unstash) {
    state.stash = state.stash.filter((f) => f.path !== unstash.dataset.unstash);
    await window.taher.saveState({ stash: state.stash });
    renderPanel();
  }
});

document.body.addEventListener("input", async (e) => {
  if (e.target.id === "widget-volume") {
    const value = Number(e.target.value);
    const readout = $("volume-readout");
    if (readout) readout.textContent = String(value);
    await window.taher.command("volume", { value: value / 100 });
    await window.TaherWidgetView.refreshLocal();
    const pill = document.querySelector(".pill.volume");
    if (pill && window.TaherWidgetView) pill.innerHTML = `${icons.volume || ""}${window.TaherWidgetView.pillLabel("volume", state)}`;
    return;
  }
  if (e.target.id === "widget-brightness") {
    const value = Number(e.target.value);
    const readout = $("brightness-readout");
    if (readout) readout.textContent = String(value);
    await window.taher.command("brightness", { value });
  }
});

document.body.addEventListener("keydown", async (e) => {
  if (e.key === "Enter" && e.target.id === "add") {
    const text = e.target.value.trim();
    if (!text) return;
    state.todos = [{ id: String(Date.now()), text, done: false }, ...(state.todos || [])];
    await window.taher.saveState({ todos: state.todos });
    e.target.value = "";
    renderPanel();
  }
});

boot();
