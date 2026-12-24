const $ = (id) => document.getElementById(id);

let state = null;
let stats = null;
let media = { playing: false };
let panelOpen = false;
let closeTimer = null;
let openTimer = null;
let pillMode = "time";
let login = null;
let message = null;

const widgetCatalog = {
  disk: "Disk",
  memory: "Memory",
  network: "Network",
  cpu: "CPU",
  weather: "Weather",
  battery: "Battery",
  volume: "Sound",
  clock: "Clock"
};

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
    pill.innerHTML = `<span>Code ${login.code}</span><span class="muted">${left}s</span>`;
    return;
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
  if (media.title) {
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

function widgetLabel(id) {
  if (!stats && id !== "clock" && id !== "weather") return widgetCatalog[id] || id;
  if (id === "disk") {
    const d = stats?.drives?.[0];
    return d ? `<span class="muted">Disk</span><b>${Math.round(d.freeGb)} GB</b>` : "Disk";
  }
  if (id === "memory") return `<span class="muted">RAM</span><b>${stats?.memory ?? "–"}%</b>`;
  if (id === "cpu") return `<span class="muted">CPU</span><b>${stats?.cpu ?? "–"}%</b>`;
  if (id === "network") return `<b>${stats?.network ? "Online" : "Offline"}</b>`;
  if (id === "battery") {
    const b = stats?.battery;
    return `<span class="muted">Battery</span><b>${b == null ? "AC" : b + "%"}</b>`;
  }
  if (id === "volume") return `<span class="muted">Sound</span><b>${Math.round((stats?.volume ?? 0) * 100)}</b>`;
  if (id === "weather") return `<b>72°</b><span class="muted wide">Clear</span>`;
  if (id === "clock") return `<b>${fmtTime()}</b>`;
  return widgetCatalog[id] || id;
}

function renderWidgets() {
  const paint = (el, ids) => {
    el.innerHTML = ids.map((id) => `<button class="pill hit" data-widget="${id}" type="button">${widgetLabel(id)}</button>`).join("");
  };
  paint($("left"), state.widgetsLeft || []);
  const right = [...(state.widgetsRight || [])];
  paint($("right"), right);
  const start = document.createElement("button");
  start.className = "pill hit";
  start.type = "button";
  start.dataset.action = "start";
  start.textContent = "Start";
  $("right").appendChild(start);
  const gear = document.createElement("button");
  gear.className = "pill hit";
  gear.type = "button";
  gear.dataset.action = "settings";
  gear.textContent = "•••";
  $("right").appendChild(gear);
}

function renderPanel() {
  const panel = $("panel");
  const now = new Date();
  const todos = state.todos || [];
  const notes = state.notifications || [];
  const stash = state.stash || [];
  panel.innerHTML = `
    <header>
      <div>
        <div class="greet">${greeting()}, ${escapeHtml(state.name)}</div>
        <div class="date">${now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}</div>
      </div>
      <div class="clock">${fmtTime(now)}</div>
    </header>
    <div class="now">
      <div class="art"></div>
      <div>
        <h3>${escapeHtml(media.title || "Nothing playing")}</h3>
        <p>${escapeHtml(media.artist || "Start something in any player")}</p>
      </div>
      <div class="transport">
        <button class="icon-btn" data-media="prev" type="button">⏮</button>
        <button class="icon-btn" data-media="playpause" type="button">${media.playing ? "❚❚" : "▶"}</button>
        <button class="icon-btn" data-media="next" type="button">⏭</button>
      </div>
    </div>
    <div class="pair">
      <div class="card">
        <h4>Timer</h4>
        <div class="big">${state.timerEnds > Date.now() ? remain(state.timerEnds) : "0:00"}</div>
        <div class="row-actions">
          <button class="chip" data-timer="10" type="button">10 min</button>
          <button class="chip" data-timer="0" type="button">Clear</button>
        </div>
      </div>
      <div class="card">
        <h4>Focus</h4>
        <div class="big">${state.focusEnds > Date.now() ? remain(state.focusEnds) : "Start a session"}</div>
        <div class="row-actions">
          <button class="chip" data-focus="25" type="button">25 min</button>
          <button class="chip" data-focus="0" type="button">Clear</button>
        </div>
      </div>
    </div>
    <div class="card">
      <h4>Stash</h4>
      ${stash.length ? stash.map((f) => `<div class="stash-item"><span>${escapeHtml(f.name)}</span><button class="chip" data-unstash="${escapeHtml(f.path)}" type="button">Remove</button></div>`).join("") : `<div class="date">Drop a file on the pill</div>`}
    </div>
    <div class="pair">
      <div class="card">
        <h4>To do</h4>
        ${todos.map((t) => `<div class="todo ${t.done ? "done" : ""}"><button data-todo="${t.id}" type="button">${escapeHtml(t.text)}</button></div>`).join("")}
      </div>
      <div class="card">
        <h4>Notifications</h4>
        ${notes.map((n) => `<div class="note-line"><span>${escapeHtml(n.body)}</span><span class="date">${escapeHtml(n.time)}</span></div>`).join("")}
      </div>
    </div>
    <div class="card">
      <h4>Today</h4>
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
  panelOpen = on;
  $("panel").classList.toggle("open", on);
  $("hint").classList.remove("show");
  window.taher.setExpanded(on);
  if (on) renderPanel();
}

function scheduleOpen() {
  clearTimeout(closeTimer);
  openTimer = setTimeout(() => setOpen(true), 140);
}
function scheduleClose() {
  clearTimeout(openTimer);
  closeTimer = setTimeout(() => setOpen(false), 280);
}

async function refreshLive() {
  stats = await window.taher.command("stats");
  media = await window.taher.command("media");
  renderWidgets();
  renderPill();
  if (panelOpen) renderPanel();
}

async function boot() {
  const ready = await window.taher.ready();
  state = ready.state;
  applyPalette(ready.palette);
  document.body.classList.toggle("bar-bottom", state.bar === "bottom");
  renderWidgets();
  renderPill();
  $("hint").classList.add("show");
  setTimeout(() => $("hint").classList.remove("show"), 6000);

  // On this Linux preview only, play the pill states that Windows would raise.
  if (ready.platform !== "win32") {
    setTimeout(() => {
      login = { code: "482913", until: Date.now() + 45000 };
      renderPill();
    }, 8000);
    setTimeout(() => {
      message = { from: "Sam", body: "Running five late", until: Date.now() + 12000 };
      renderPill();
    }, 20000);
  }

  window.taher.on("state", (next) => {
    state = { ...state, ...next };
    applyPalette(next.palette);
    document.body.classList.toggle("bar-bottom", state.bar === "bottom");
    renderWidgets();
    renderPill();
    if (panelOpen) renderPanel();
  });

  setInterval(() => {
    renderPill();
    if (panelOpen) {
      const clock = document.querySelector(".panel .clock");
      if (clock) clock.textContent = fmtTime();
    }
  }, 1000);
  setInterval(refreshLive, 4000);
  refreshLive();
}

document.addEventListener("mousemove", (e) => {
  if (!panelOpen) return;
  const hit = e.target.closest(".hit");
  window.taher.setIgnore(!hit);
});
document.addEventListener("mouseleave", () => {
  if (panelOpen) window.taher.setIgnore(true);
});

$("pill").addEventListener("mouseenter", scheduleOpen);
$("panel").addEventListener("mouseenter", () => { clearTimeout(closeTimer); });
$("shell").addEventListener("mouseleave", scheduleClose);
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
  if (pillMode === "code" && login) {
    try { await navigator.clipboard.writeText(login.code); } catch { /* clipboard may be blocked */ }
    login = null;
    renderPill();
  }
});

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
    const id = widget.dataset.widget;
    if (id === "volume" || id === "battery" || id === "network") {
      window.taher.openPanel("quick");
      return;
    }
    const pop = $("pop");
    const rect = widget.getBoundingClientRect();
    pop.style.left = `${Math.min(rect.left, window.innerWidth - 200)}px`;
    pop.innerHTML = `<b>${widgetCatalog[id] || id}</b><div class="date">${widget.textContent}</div>`;
    pop.classList.add("open");
    return;
  }
  if (!e.target.closest("#pop")) $("pop").classList.remove("open");

  const action = e.target.closest("[data-action]");
  if (action?.dataset.action === "start") window.taher.openPanel("start");
  if (action?.dataset.action === "settings") window.taher.openPanel("settings");

  const mediaBtn = e.target.closest("[data-media]");
  if (mediaBtn && e.target.closest("#panel")) {
    media = await window.taher.command("media-control", { action: mediaBtn.dataset.media });
    renderPanel();
  }
  const timer = e.target.closest("[data-timer]");
  if (timer) {
    const min = Number(timer.dataset.timer);
    state.timerEnds = min ? Date.now() + min * 60000 : 0;
    await window.taher.saveState({ timerEnds: state.timerEnds });
    renderPanel();
    renderPill();
  }
  const focus = e.target.closest("[data-focus]");
  if (focus) {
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
