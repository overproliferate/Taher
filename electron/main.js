const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, globalShortcut } = require("electron");
const { spawn, execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const isWin = process.platform === "win32";
const BAR_H = 46;

let barWin = null;
let panelWin = null;
let tray = null;
let helper = null;
let helperBuf = "";
let nextId = 1;
const pending = new Map();
let quitting = false;
let expanded = false;
let state = null;

const defaultState = () => ({
  bar: "top",
  hideTaskbar: true,
  wallpaper: "system",
  name: os.userInfo().username || "there",
  widgetsLeft: ["disk", "memory", "network", "cpu"],
  widgetsRight: ["weather", "battery", "volume"],
  todos: [
    { id: "t1", text: "Book the train to Upp…", done: false },
    { id: "t2", text: "Mail: Your train tickets", done: false }
  ],
  notes: "",
  stash: [],
  notifications: [
    { id: "n1", title: "Mail", body: "Your train tickets", time: "2m" }
  ],
  events: seedEvents(),
  timerEnds: 0,
  focusEnds: 0
});

function seedEvents() {
  const now = new Date();
  const soon = new Date(now.getTime() + 18 * 60000);
  const later = new Date(now.getTime() + 3 * 3600000);
  const evening = new Date(now);
  evening.setHours(19, 30, 0, 0);
  const fmt = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return [
    { id: "e1", title: "Standup", time: fmt(soon), at: soon.toISOString() },
    { id: "e2", title: "Design review", time: fmt(later), at: later.toISOString() },
    { id: "e3", title: "Dinner with Sam", time: fmt(evening), at: evening.toISOString() }
  ];
}

function statePath() {
  return path.join(app.getPath("userData"), "state.json");
}

function loadState() {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(), "utf8"));
    state = { ...defaultState(), ...raw };
  } catch {
    state = defaultState();
  }
  if (!state.name) state.name = os.userInfo().username || "there";
}

function saveState() {
  fs.mkdirSync(path.dirname(statePath()), { recursive: true });
  fs.writeFileSync(statePath(), JSON.stringify(state, null, 2));
}

function resourcePath(...parts) {
  if (app.isPackaged) return path.join(process.resourcesPath, ...parts);
  return path.join(__dirname, "..", ...parts);
}

function helperExe() {
  const packed = path.join(process.resourcesPath || "", "helper", "TaherHelper.exe");
  const local = path.join(__dirname, "..", "resources", "helper", "TaherHelper.exe");
  if (fs.existsSync(packed)) return packed;
  if (fs.existsSync(local)) return local;
  return null;
}

function restoreExe() {
  const packed = path.join(process.resourcesPath || "", "helper", "TaherRestore.exe");
  const local = path.join(__dirname, "..", "resources", "helper", "TaherRestore.exe");
  if (fs.existsSync(packed)) return packed;
  if (fs.existsSync(local)) return local;
  return null;
}

function restoreTaskbar() {
  if (!isWin) return;
  const exe = restoreExe();
  if (exe) {
    try { execFile(exe, [], { windowsHide: true }); } catch { /* fallback below */ }
  }
  execFile("powershell.exe", ["-NoProfile", "-Command",
    "Add-Type -Name W -Namespace T -MemberDefinition '[DllImport(\"user32.dll\")] public static extern IntPtr FindWindow(string c, string n); [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int c);'; $h=[T.W]::FindWindow('Shell_TrayWnd',$null); if($h -ne [IntPtr]::Zero){[T.W]::ShowWindow($h,5)}"
  ], { windowsHide: true }, () => {});
}

function startHelper() {
  if (!isWin) return;
  const exe = helperExe();
  if (!exe) {
    console.error("TaherHelper.exe missing");
    return;
  }
  helper = spawn(exe, ["--parent", String(process.pid)], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true
  });
  helper.stdout.setEncoding("utf8");
  helper.stdout.on("data", (chunk) => {
    helperBuf += chunk;
    let idx;
    while ((idx = helperBuf.indexOf("\n")) >= 0) {
      const line = helperBuf.slice(0, idx).trim();
      helperBuf = helperBuf.slice(idx + 1);
      if (!line) continue;
      try { onHelperMessage(JSON.parse(line)); } catch { /* ignore bad line */ }
    }
  });
  helper.on("exit", () => {
    helper = null;
    if (!quitting) restoreTaskbar();
  });
}

function onHelperMessage(msg) {
  if (msg.type === "reply" && pending.has(msg.id)) {
    const { resolve } = pending.get(msg.id);
    pending.delete(msg.id);
    resolve(msg.payload);
    return;
  }
  if (barWin && !barWin.isDestroyed()) barWin.webContents.send("helper-event", msg);
  if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send("helper-event", msg);
  if (msg.type === "win") openPanel("start");
  if (msg.type === "alt-tab") openPanel("alttab", msg);
  if (msg.type === "alt-up" || msg.type === "alt-key" || msg.type === "alt-cancel") {
    if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send("helper-event", msg);
  }
  if (msg.type === "emergency-quit") quitApp();
}

function helperCommand(cmd, payload = {}) {
  if (!isWin || !helper || !helper.stdin.writable) {
    return Promise.resolve(mockHelper(cmd, payload));
  }
  const id = nextId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ ok: false, error: "timeout" });
    }, 4000);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); }
    });
    helper.stdin.write(JSON.stringify({ id, cmd, ...payload }) + "\n");
  });
}

function mockHelper(cmd) {
  if (cmd === "stats") {
    return {
      cpu: 18, memory: 42, memoryUsedGb: 6.7, memoryTotalGb: 16,
      battery: 61, charging: false, batterySaver: false,
      drives: [{ name: "C:\\", freeGb: 214, totalGb: 512 }],
      network: true, volume: 0.4, muted: false, brightness: 70
    };
  }
  if (cmd === "windows") {
    return {
      windows: [
        { hwnd: "1", title: "Notes", process: "notepad" },
        { hwnd: "2", title: "Files", process: "explorer" },
        { hwnd: "3", title: "Browser", process: "chrome" }
      ]
    };
  }
  if (cmd === "apps") {
    return {
      apps: [
        { name: "Notepad", target: "notepad", kind: "app" },
        { name: "Calculator", target: "calc", kind: "app" },
        { name: "Settings", target: "ms-settings:", kind: "app" }
      ]
    };
  }
  if (cmd === "media") return { playing: false };
  if (cmd === "wallpaper") return { path: "" };
  return { ok: true };
}

function placeBar() {
  if (!barWin) return;
  const display = screen.getPrimaryDisplay();
  const b = display.bounds;
  const height = expanded ? Math.min(b.height - 8, 820) : BAR_H + 8;
  const y = state.bar === "bottom" ? b.y + b.height - height : b.y;
  barWin.setBounds({ x: b.x, y, width: b.width, height });
}

function createBar() {
  barWin = new BrowserWindow({
    width: 1200,
    height: BAR_H + 8,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    focusable: true,
    fullscreenable: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  barWin.setAlwaysOnTop(true, "screen-saver");
  barWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  barWin.loadFile(path.join(__dirname, "..", "src", "bar.html"));
  barWin.on("closed", () => { barWin = null; });
  placeBar();
  // Keep the collapsed bar clickable. Click-through is only used while the
  // hover panel is open, and only over empty parts of that taller window.
  barWin.setIgnoreMouseEvents(false);
}

function openPanel(name, extra) {
  if (panelWin && !panelWin.isDestroyed()) {
    panelWin.webContents.send("panel", { name, extra });
    panelWin.show();
    panelWin.focus();
    helperCommand("mode", { start: name === "start", altTab: name === "alttab" });
    return;
  }
  const display = screen.getPrimaryDisplay().bounds;
  panelWin = new BrowserWindow({
    x: display.x,
    y: display.y,
    width: display.width,
    height: display.height,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    fullscreenable: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  panelWin.setAlwaysOnTop(true, "screen-saver");
  panelWin.loadFile(path.join(__dirname, "..", "src", "panel.html"));
  panelWin.webContents.on("did-finish-load", () => {
    panelWin.webContents.send("panel", { name, extra });
    panelWin.focus();
  });
  panelWin.on("closed", () => {
    panelWin = null;
    helperCommand("mode", { start: false, altTab: false });
  });
  helperCommand("mode", { start: name === "start", altTab: name === "alttab" });
}

function closePanel() {
  if (panelWin && !panelWin.isDestroyed()) panelWin.close();
  helperCommand("mode", { start: false, altTab: false });
}

async function applyShell() {
  placeBar();
  if (state.hideTaskbar && isWin) {
    await helperCommand("hide-taskbar", { bar: state.bar, height: BAR_H + 6 });
  } else {
    await helperCommand("show-taskbar");
    if (isWin) restoreTaskbar();
  }
  if (barWin) barWin.webContents.send("state", state);
}

function createTray() {
  const iconPath = path.join(__dirname, "..", "assets", "icon.png");
  let image = nativeImage.createFromPath(iconPath);
  if (image.isEmpty()) image = nativeImage.createEmpty();
  tray = new Tray(image.resize({ width: 16, height: 16 }));
  tray.setToolTip("Taher");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Taher settings", click: () => openPanel("settings") },
    { label: "Start search", click: () => openPanel("start") },
    { type: "separator" },
    { label: "Show Windows taskbar", click: async () => {
      state.hideTaskbar = false;
      saveState();
      await applyShell();
    }},
    { label: "Quit Taher", click: () => quitApp() }
  ]));
  tray.on("click", () => openPanel("settings"));
}

async function quitApp() {
  if (quitting) return;
  quitting = true;
  try { await helperCommand("show-taskbar"); } catch { /* restore below */ }
  restoreTaskbar();
  if (helper) {
    try { helper.stdin.write(JSON.stringify({ cmd: "quit" }) + "\n"); } catch { /* ignore */ }
  }
  app.quit();
}

function paletteFromImage(filePath) {
  try {
    const img = nativeImage.createFromPath(filePath);
    if (img.isEmpty()) return null;
    const small = img.resize({ width: 48, height: 28 });
    const { width, height } = small.getSize();
    const buf = small.toBitmap();
    let r = 0, g = 0, b = 0, n = 0;
    let ar = 0, ag = 0, ab = 0, best = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const bb = buf[i], gg = buf[i + 1], rr = buf[i + 2];
        r += rr; g += gg; b += bb; n++;
        const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
        const sat = max === 0 ? 0 : (max - min) / max;
        const score = sat * max;
        if (score > best) { best = score; ar = rr; ag = gg; ab = bb; }
      }
    }
    r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
    return {
      panel: `rgba(${Math.round(r * 0.22)}, ${Math.round(g * 0.22)}, ${Math.round(b * 0.28)}, 0.78)`,
      pill: `rgba(${Math.round(r * 0.18)}, ${Math.round(g * 0.18)}, ${Math.round(b * 0.24)}, 0.72)`,
      accent: `rgb(${ar}, ${ag}, ${ab})`,
      text: "#f4f7fb"
    };
  } catch {
    return null;
  }
}

async function currentWallpaperPath() {
  if (state.wallpaper && state.wallpaper !== "system") {
    const built = path.join(resourcePath("assets", "wallpapers"), state.wallpaper);
    const packed = path.join(process.resourcesPath || "", "wallpapers", state.wallpaper);
    if (fs.existsSync(built)) return built;
    if (fs.existsSync(packed)) return packed;
  }
  const wall = await helperCommand("wallpaper");
  return wall && wall.path ? wall.path : "";
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => openPanel("settings"));
}

app.whenReady().then(async () => {
  loadState();
  startHelper();
  createBar();
  createTray();
  // Give the helper a moment to become ready, then hide the taskbar.
  setTimeout(() => { applyShell(); }, 600);

  ipcMain.handle("ready", async () => {
    const wall = await currentWallpaperPath();
    return {
      state,
      platform: process.platform,
      palette: wall ? paletteFromImage(wall) : null,
      wallpapers: ["starry-night.jpg", "great-wave.jpg", "water-lilies.jpg", "irises.jpg"]
    };
  });
  ipcMain.handle("get-state", () => state);
  ipcMain.handle("save-state", async (_e, patch) => {
    state = { ...state, ...patch };
    saveState();
    if (patch.bar || patch.hideTaskbar !== undefined || patch.wallpaper) {
      if (patch.wallpaper && patch.wallpaper !== "system") {
        const file = await currentWallpaperPath();
        if (file && isWin) await helperCommand("set-wallpaper", { path: file });
      }
      await applyShell();
    }
    const wall = await currentWallpaperPath();
    const palette = wall ? paletteFromImage(wall) : null;
    if (barWin) barWin.webContents.send("state", { ...state, palette });
    return state;
  });
  ipcMain.handle("helper", async (_e, cmd, payload) => helperCommand(cmd, payload));
  ipcMain.on("set-ignore", (_e, ignore) => {
    if (barWin && !barWin.isDestroyed()) barWin.setIgnoreMouseEvents(!!ignore, { forward: true });
  });
  ipcMain.on("set-expanded", (_e, on) => {
    expanded = !!on;
    placeBar();
    if (barWin && !barWin.isDestroyed()) {
      barWin.setIgnoreMouseEvents(expanded, { forward: true });
    }
  });
  ipcMain.on("open-panel", (_e, name) => openPanel(name));
  ipcMain.on("close-panel", () => closePanel());
  ipcMain.on("quit", () => quitApp());

  screen.on("display-metrics-changed", () => placeBar());

  // Backup shortcuts. On Windows the helper also catches the real Win key and Alt+Tab.
  globalShortcut.register("Control+Space", () => openPanel("start"));
  globalShortcut.register("Control+Alt+Tab", () => openPanel("alttab"));
  globalShortcut.register("Control+Alt+Shift+Q", () => quitApp());
});

app.on("before-quit", () => {
  quitting = true;
  globalShortcut.unregisterAll();
  restoreTaskbar();
});

app.on("will-quit", () => {
  restoreTaskbar();
});

app.on("window-all-closed", () => {
  // The bar window stays open while Taher runs. If it is gone, restore and exit.
  if (!quitting) quitApp();
});

process.on("exit", () => restoreTaskbar());
process.on("SIGINT", () => { restoreTaskbar(); process.exit(0); });
process.on("uncaughtException", (err) => {
  console.error(err);
  restoreTaskbar();
});
