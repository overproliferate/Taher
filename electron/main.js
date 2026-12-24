const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, globalShortcut, shell, safeStorage, powerSaveBlocker } = require("electron");
const ai = require("./ai");
const jarvis = require("./jarvis");
const crypto = require("crypto");
const { createAgentServer, HOST } = require("./agent");
const { allowedDesktopUrl, desktopUrlForMode } = require("./viewer");
const live = require("./live");
const { WIDGETS, widgetById } = require("../src/widget-catalog");
const startup = require("./startup");
const { registerIdentity } = require("./identity");
const notices = require("./notifications");
const { spawn, execFile, execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const isWin = process.platform === "win32";
const BAR_H = 76;

let barWin = null;
let panelWin = null;
let viewerWin = null;
let tray = null;
let helper = null;
let helperBuf = "";
let nextId = 1;
const pending = new Map();
let quitting = false;
let expanded = false;
let helperReady = false;
let barReady = false;
let shellTimer = null;
let awakeId = null;
const appStarted = Date.now();
let state = null;
let pendingPanel = null;

const defaultState = () => ({
  bar: "top",
  hideTaskbar: true,
  theme: "dark",
  autoStart: true,
  weatherCity: "",
  stockSymbol: "",
  watchlist: [],
  worldZone: "UTC",
  wallpaper: "system",
  name: os.userInfo().username || "there",
  widgetsLeft: ["disk", "memory", "network", "cpu"],
  widgetsRight: ["battery", "volume", "weather"],
  spotlightShortcut: "Control+Space",
  searchFolders: ["Desktop", "Documents", "Downloads", "Pictures"],
  aiProvider: "grok",
  aiModels: {},
  jarvisWebhookUrl: "",
  jarvisInboxUrl: "",
  aiInterface: true,
  desktopUrl: "",
  todos: [
    { id: "t1", text: "Book the train", done: false },
    { id: "t2", text: "Mail the train tickets", done: false }
  ],
  notes: "",
  stash: [],
  notifications: [],
  events: seedEvents(),
  timerEnds: 0,
  focusEnds: 0
});

function seedEvents() {
  const now = new Date();
  const soon = new Date(now.getTime() + 95 * 60000);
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
  if (state.theme !== "light" && state.theme !== "dark") state.theme = "dark";
  if (state.autoStart !== false) state.autoStart = true;
  state.desktopUrl = allowedDesktopUrl(state.desktopUrl);
  // Older saves kept a second clock beside the weather pill. Keep one weather/clock pill.
  if (Array.isArray(state.widgetsRight) && state.widgetsRight.includes("weather") && state.widgetsRight.includes("clock")) {
    state.widgetsRight = state.widgetsRight.filter((id) => id !== "clock");
    saveState();
  }
  const cleaned = notices.cleanNotifications(state.notifications);
  if (cleaned.length !== (state.notifications || []).length) {
    state.notifications = cleaned;
    saveState();
  } else {
    state.notifications = cleaned;
  }
}

let notificationAccess = {
  status: process.platform === "win32" ? "unspecified" : "unavailable",
  detail: process.platform === "win32"
    ? "Notification access is needed before Taher can show Windows notifications, including notifications mirrored from a phone."
    : "Notification access is needed. This preview is not running on Windows, so Taher cannot read Windows or phone notifications."
};

function previewNotificationsEnabled() {
  return process.argv.includes("--preview-notifications");
}

function withAccess(payload) {
  return { ...payload, notificationAccess, previewNotifications: previewNotificationsEnabled() };
}

async function refreshNotificationAccess() {
  if (!isWin) return notificationAccess;
  const result = await helperCommand("notification-access");
  if (result && result.status) notificationAccess = { status: result.status, detail: result.detail || "" };
  return notificationAccess;
}

async function ingestNotification(raw, fresh) {
  const note = notices.normalizeNotification(raw);
  if (!note.title && !note.body) return;
  state.notifications = notices.rememberNotification(state.notifications, note);
  saveState();
  await broadcastState();
  if (!fresh || !barWin || barWin.isDestroyed()) return;
  const code = notices.loginCodeFromNotification(note);
  barWin.webContents.send("notification", { note, code, seconds: code ? 30 : 6 });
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

function stashRestoreTool() {
  if (!isWin) return;
  const exe = restoreExe();
  const root = process.env.LOCALAPPDATA;
  if (!exe || !root) return;
  try {
    const dir = path.join(root, "Taher");
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(exe, path.join(dir, "TaherRestore.exe"));
  } catch {
    // The copy is a recovery spare. The installed restore tool still runs.
  }
}

function regExe(args) {
  execFileSync("reg.exe", args, { windowsHide: true, timeout: 4000 });
}

function syncRunKey(enabled, exe) {
  if (!isWin) return;
  try {
    if (enabled) {
      regExe(["add", startup.RUN_KEY, "/v", startup.RUN_VALUE, "/t", "REG_SZ", "/d", startup.runCommand(exe), "/f"]);
      // A previous Windows "disable" flag would otherwise block the Run entry.
      try { regExe(["delete", startup.STARTUP_APPROVED_KEY, "/v", startup.RUN_VALUE, "/f"]); } catch { /* not disabled */ }
    } else {
      try { regExe(["delete", startup.RUN_KEY, "/v", startup.RUN_VALUE, "/f"]); } catch { /* already absent */ }
      try { regExe(["delete", startup.RUN_KEY, "/v", "taher", "/f"]); } catch { /* already absent */ }
    }
  } catch (err) {
    console.error("Taher startup entry failed", err.message);
  }
}

function applyLoginItem() {
  const enabled = startup.startupWanted(state);
  const exe = startup.loginExecutable();
  // Unpackaged Linux preview remembers the setting and does not register a Windows login item.
  if (!isWin && !app.isPackaged) return { ok: true, enabled, registered: false, preview: true };
  try {
    app.setLoginItemSettings(startup.loginItemOptions(enabled, exe));
  } catch (err) {
    console.error("Taher login item failed", err.message);
  }
  syncRunKey(enabled, exe);
  let registered = enabled;
  try {
    const item = app.getLoginItemSettings({ path: exe, args: enabled ? ["--opened-at-login"] : [] });
    registered = !!item.openAtLogin;
  } catch {
    registered = enabled;
  }
  return { ok: true, enabled, registered, path: exe };
}

function restoreTaskbar() {
  if (!isWin) return;
  const candidates = [
    restoreExe(),
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Taher", "TaherRestore.exe") : null
  ].filter(Boolean);
  for (const exe of candidates) {
    try {
      execFileSync(exe, [], { windowsHide: true, timeout: 5000 });
      return;
    } catch {
      // Try the next restore path.
    }
  }
  try {
    execFileSync("powershell.exe", ["-NoProfile", "-Command",
      "Add-Type -Name W -Namespace T -MemberDefinition '[DllImport(\"user32.dll\")] public static extern IntPtr FindWindow(string c, string n); [DllImport(\"user32.dll\")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string n); [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int c);'; $h=[T.W]::FindWindow('Shell_TrayWnd',$null); if($h -ne [IntPtr]::Zero){[T.W]::ShowWindow($h,5)}; $s=[IntPtr]::Zero; do { $s=[T.W]::FindWindowEx([IntPtr]::Zero,$s,'Shell_SecondaryTrayWnd',$null); if($s -ne [IntPtr]::Zero){[T.W]::ShowWindow($s,5)} } while($s -ne [IntPtr]::Zero)"
    ], { windowsHide: true, timeout: 5000 });
  } catch {
    // Last resort failed. TaherRestore.exe is the manual recovery.
  }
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
  if (msg.type === "ready") {
    helperReady = true;
    requestShell();
    helperCommand("notification-request").then((result) => {
      if (result && result.status) notificationAccess = { status: result.status, detail: result.detail || "" };
      broadcastState();
    }).catch(() => {});
    return;
  }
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
  if (msg.type === "notification-access") {
    notificationAccess = { status: msg.status || "unspecified", detail: msg.detail || "" };
    broadcastState();
  }
  if (msg.type === "notification-sync" && Array.isArray(msg.items)) {
    state.notifications = msg.items.map((item) => notices.normalizeNotification(item)).filter((note) => note.title || note.body);
    saveState();
    broadcastState();
  }
  if (msg.type === "notification" && msg.item) ingestNotification(msg.item, true);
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
    }, cmd === "windows" || cmd === "notification-request" ? 60000 : 4000);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); }
    });
    helper.stdin.write(JSON.stringify({ id, cmd, ...payload }) + "\n");
  });
}

let spotlightRegistered = false;

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const wanted = String(state?.spotlightShortcut || "Control+Space").trim() || "Control+Space";
  spotlightRegistered = globalShortcut.register(wanted, () => openPanel("spotlight"));
  const altOk = globalShortcut.register("Control+Alt+Tab", () => openPanel("alttab"));
  globalShortcut.register("Control+Alt+Shift+Q", () => quitApp());
  if (!spotlightRegistered || !altOk) {
    console.error("Taher shortcut registration failed", { spotlight: wanted, spotlightRegistered, altOk });
  }
  return spotlightRegistered;
}

function folderPath(name) {
  const raw = String(name || "").trim();
  if (!raw) return "";
  if (path.isAbsolute(raw)) return raw;
  const home = os.homedir();
  const map = {
    desktop: path.join(home, "Desktop"),
    documents: path.join(home, "Documents"),
    downloads: path.join(home, "Downloads"),
    pictures: path.join(home, "Pictures")
  };
  return map[raw.toLowerCase()] || path.join(home, raw);
}

const SKIP_DIRS = new Set(["node_modules", ".git", "AppData", "Application Data", ".cache", ".local"]);
let fileCache = { at: 0, key: "", files: [] };

function collectFiles() {
  const folders = (state.searchFolders || ["Desktop", "Documents", "Downloads", "Pictures"]).map(folderPath).filter(Boolean);
  const key = folders.join("|");
  if (fileCache.key === key && Date.now() - fileCache.at < 20000) return fileCache.files;
  const files = [];
  const walk = (dir, depth) => {
    if (files.length >= 4000 || depth > 4) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (files.length >= 4000) return;
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        files.push({ path: full, name: entry.name, kind: "folder" });
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        files.push({ path: full, name: entry.name, kind: "file" });
      }
    }
  };
  for (const dir of folders) {
    if (fs.existsSync(dir)) walk(dir, 0);
  }
  fileCache = { at: Date.now(), key, files };
  return files;
}

function scanFolders(query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  return collectFiles()
    .filter((f) => f.name.toLowerCase().includes(q))
    .slice(0, 12)
    .map((f) => ({ ...f, source: "scan" }));
}

async function searchFiles(query) {
  const q = String(query || "").trim();
  if (!q) return { files: [], source: "none" };
  if (isWin) {
    const indexed = await helperCommand("search-index", { query: q });
    if (indexed && Array.isArray(indexed.files) && indexed.files.length) {
      return { files: indexed.files.slice(0, 12), source: "index" };
    }
  }
  return { files: scanFolders(q), source: "scan" };
}

function filePreview(filePath) {
  const full = path.resolve(String(filePath || ""));
  if (!full || !fs.existsSync(full)) return { ok: false };
  const stat = fs.statSync(full);
  const ext = path.extname(full).toLowerCase();
  const image = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"].includes(ext);
  let preview = null;
  if (image && stat.isFile() && stat.size < 4_000_000) {
    const buf = fs.readFileSync(full);
    const mime = ext === ".png" ? "image/png" : ext === ".gif" ? "image/gif" : ext === ".webp" ? "image/webp" : ext === ".bmp" ? "image/bmp" : "image/jpeg";
    preview = `data:${mime};base64,${buf.toString("base64")}`;
  }
  return {
    ok: true,
    name: path.basename(full),
    path: full,
    kind: stat.isDirectory() ? "Folder" : (ext ? ext.slice(1).toUpperCase() + " file" : "File"),
    size: stat.isDirectory() ? "" : formatSize(stat.size),
    modified: stat.mtime.toLocaleString(),
    preview
  };
}

function formatSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function aiDir() {
  return app.getPath("userData");
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function keyPath() { return path.join(aiDir(), "ai-keys.json"); }
function usagePath() { return path.join(aiDir(), "ai-usage.json"); }
function historyPath() { return path.join(aiDir(), "ai-history.json"); }

function loadKeyRecord() {
  return readJson(keyPath(), { encrypted: false, keys: {}, hints: {} });
}

function saveProviderKey(provider, key) {
  if (!ai.PROVIDERS[provider]) return { ok: false };
  const record = loadKeyRecord();
  const trimmed = String(key || "").trim();
  if (!trimmed) return { ok: false };
  if (safeStorage.isEncryptionAvailable()) {
    record.encrypted = true;
    record.keys[provider] = safeStorage.encryptString(trimmed).toString("base64");
  } else {
    record.encrypted = false;
    record.keys[provider] = Buffer.from(trimmed, "utf8").toString("base64");
  }
  record.hints[provider] = ai.maskHint(trimmed);
  writeJson(keyPath(), record);
  return { ok: true, hint: record.hints[provider], encrypted: record.encrypted };
}

function clearProviderKey(provider) {
  const record = loadKeyRecord();
  delete record.keys[provider];
  delete record.hints[provider];
  writeJson(keyPath(), record);
  return { ok: true };
}

function readProviderKey(provider) {
  const record = loadKeyRecord();
  const stored = record.keys?.[provider];
  if (!stored) return "";
  try {
    const buf = Buffer.from(stored, "base64");
    if (record.encrypted && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(buf);
    if (!record.encrypted) return buf.toString("utf8");
  } catch {
    return "";
  }
  return "";
}

function aiStatus() {
  const record = loadKeyRecord();
  const events = readJson(usagePath(), []);
  return {
    providers: ai.providerList(),
    defaultProvider: state.aiProvider || "grok",
    models: state.aiModels || {},
    hints: record.hints || {},
    encrypted: !!record.encrypted && safeStorage.isEncryptionAvailable(),
    usage: ai.summarizeUsage(events),
    history: readJson(historyPath(), []),
    jarvis: jarvisPublicStatus()
  };
}

function recordUsage(provider, parsed) {
  const events = readJson(usagePath(), []);
  events.push({
    provider,
    at: new Date().toISOString(),
    inputTokens: parsed.inputTokens,
    outputTokens: parsed.outputTokens
  });
  writeJson(usagePath(), events.slice(-2000));
}

function appendHistory(entry) {
  const history = readJson(historyPath(), []);
  history.push(entry);
  writeJson(historyPath(), history.slice(-80));
}

function jarvisKeyPath() { return path.join(aiDir(), "jarvis-keys.json"); }
function jarvisInboxPath() { return path.join(aiDir(), "jarvis-inbox.json"); }

function loadJarvisKeys() {
  return readJson(jarvisKeyPath(), { encrypted: false, keys: {}, hints: {} });
}

function readJarvisSecret(name) {
  const record = loadJarvisKeys();
  const stored = record.keys?.[name];
  if (!stored) return "";
  try {
    const buf = Buffer.from(stored, "base64");
    if (record.encrypted && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(buf);
    if (!record.encrypted) return buf.toString("utf8");
  } catch {
    return "";
  }
  return "";
}

function saveJarvisSecret(name, value) {
  if (name !== "senderKey" && name !== "inboxToken") return { ok: false };
  const trimmed = String(value || "").trim();
  if (!trimmed) return { ok: false };
  const record = loadJarvisKeys();
  if (safeStorage.isEncryptionAvailable()) {
    record.encrypted = true;
    record.keys[name] = safeStorage.encryptString(trimmed).toString("base64");
  } else {
    record.encrypted = false;
    record.keys[name] = Buffer.from(trimmed, "utf8").toString("base64");
  }
  record.hints[name] = jarvis.maskHint(trimmed);
  writeJson(jarvisKeyPath(), record);
  return { ok: true, hint: record.hints[name] };
}

function clearJarvisSecret(name) {
  const record = loadJarvisKeys();
  delete record.keys[name];
  delete record.hints[name];
  writeJson(jarvisKeyPath(), record);
  return { ok: true };
}

function jarvisConnection() {
  return {
    webhookUrl: state?.jarvisWebhookUrl || "",
    inboxUrl: state?.jarvisInboxUrl || "",
    senderKey: readJarvisSecret("senderKey"),
    inboxToken: readJarvisSecret("inboxToken")
  };
}

function jarvisPublicStatus() {
  const record = loadJarvisKeys();
  const connection = jarvis.jarvisConnectionState(jarvisConnection());
  const inbox = readJson(jarvisInboxPath(), { lastSeq: 0, pending: [] });
  const pending = Array.isArray(inbox.pending) ? inbox.pending : [];
  return {
    configured: connection.configured,
    message: connection.message,
    webhookUrl: state?.jarvisWebhookUrl || "",
    inboxUrl: state?.jarvisInboxUrl || "",
    senderHint: record.hints?.senderKey || "",
    inboxHint: record.hints?.inboxToken || "",
    waiting: pending.length > 0,
    timedOut: pending.some((item) => item.timedOut)
  };
}

function redactJarvis(text) {
  let out = String(text || "");
  for (const secret of [readJarvisSecret("senderKey"), readJarvisSecret("inboxToken")]) {
    if (secret) out = out.split(secret).join("••••");
  }
  return out;
}

function notifyJarvis(payload) {
  if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send("jarvis", payload);
}

let jarvisTimer = null;
let jarvisPolling = false;

function saveJarvisInbox(inbox) {
  writeJson(jarvisInboxPath(), {
    lastSeq: Number(inbox.lastSeq) || 0,
    pending: Array.isArray(inbox.pending) ? inbox.pending : []
  });
}

function startJarvisPoll() {
  if (jarvisTimer) return;
  jarvisTimer = setInterval(() => { pollJarvis().catch(() => {}); }, 2000);
  pollJarvis().catch(() => {});
}

function stopJarvisPollIfIdle() {
  const inbox = readJson(jarvisInboxPath(), { pending: [] });
  if ((inbox.pending || []).length) return;
  if (jarvisTimer) clearInterval(jarvisTimer);
  jarvisTimer = null;
}

async function pollJarvis() {
  if (jarvisPolling) return;
  const connection = jarvis.jarvisConnectionState(jarvisConnection());
  const inbox = readJson(jarvisInboxPath(), { lastSeq: 0, pending: [] });
  if (!connection.configured || !(inbox.pending || []).length) {
    stopJarvisPollIfIdle();
    return;
  }
  jarvisPolling = true;
  try {
    const now = Date.now();
    let timedOut = false;
    for (const item of inbox.pending) {
      if (!item.timedOut && now - Date.parse(item.sentAt) >= 5 * 60 * 1000) {
        item.timedOut = true;
        timedOut = true;
      }
    }
    if (timedOut) {
      saveJarvisInbox(inbox);
      notifyJarvis({ type: "timeout" });
    }
    const token = readJarvisSecret("inboxToken");
    let response;
    try {
      response = await fetch(jarvis.repliesUrl(connection.inboxUrl, inbox.lastSeq || 0), {
        headers: { authorization: `Bearer ${token}` }
      });
    } catch {
      return;
    }
    if (!response.ok) return;
    let payload = null;
    try { payload = await response.json(); } catch { return; }
    const matched = jarvis.matchReplies({
      pendingIds: inbox.pending.map((item) => item.id),
      lastSeq: inbox.lastSeq || 0,
      replies: payload
    });
    for (const reply of matched.accepted) {
      appendHistory({ provider: "jarvis", role: "assistant", text: reply.text, at: new Date().toISOString(), id: reply.id });
      const events = readJson(usagePath(), []);
      events.push({ provider: "jarvis", kind: "reply", at: new Date().toISOString() });
      writeJson(usagePath(), events.slice(-2000));
    }
    const still = new Set(matched.pendingIds);
    saveJarvisInbox({
      lastSeq: matched.lastSeq,
      pending: inbox.pending.filter((item) => still.has(item.id))
    });
    if (matched.accepted.length) notifyJarvis({ type: "reply" });
    stopJarvisPollIfIdle();
  } finally {
    jarvisPolling = false;
  }
}

async function sendJarvis(prompt) {
  const connection = jarvis.jarvisConnectionState(jarvisConnection());
  if (!connection.configured) {
    return { ok: false, notConnected: true, error: jarvis.NOT_CONNECTED };
  }
  const id = crypto.randomUUID();
  const sentAt = new Date().toISOString();
  const history = readJson(historyPath(), []).filter((m) => m.provider === "jarvis");
  appendHistory({ provider: "jarvis", role: "user", text: prompt, at: sentAt, id });
  const events = readJson(usagePath(), []);
  events.push({ provider: "jarvis", kind: "sent", at: sentAt });
  writeJson(usagePath(), events.slice(-2000));
  notifyJarvis({ type: "sent", id });

  const req = jarvis.buildJarvisPost({
    webhookUrl: state.jarvisWebhookUrl,
    senderKey: readJarvisSecret("senderKey"),
    id,
    text: prompt,
    history,
    sentAt
  });
  let response;
  try {
    response = await fetch(req.url, {
      method: "POST",
      headers: req.headers,
      body: JSON.stringify(req.body)
    });
  } catch {
    return { ok: false, error: "Could not reach the Jarvis webhook.", history: readJson(historyPath(), []) };
  }
  if (!response.ok) {
    let detail = "";
    try { detail = (await response.text()).slice(0, 180); } catch { detail = ""; }
    const error = redactJarvis(detail ? `Jarvis webhook returned ${response.status}: ${detail}` : `Jarvis webhook returned ${response.status}`);
    return { ok: false, error, history: readJson(historyPath(), []) };
  }
  const inbox = readJson(jarvisInboxPath(), { lastSeq: 0, pending: [] });
  inbox.pending = [...(inbox.pending || []), { id, sentAt, timedOut: false }];
  saveJarvisInbox(inbox);
  startJarvisPoll();
  return {
    ok: true,
    pending: true,
    id,
    history: readJson(historyPath(), []),
    usage: ai.summarizeUsage(readJson(usagePath(), []))
  };
}

async function runAiChat(payload) {
  const requested = payload.provider || state.aiProvider || "grok";
  const prompt = String(payload.prompt || "").trim();
  if (!prompt) return { ok: false, error: "Type a prompt first." };
  if (requested === "jarvis") return sendJarvis(prompt);
  const provider = ai.PROVIDERS[requested] ? requested : (ai.PROVIDERS[state.aiProvider] ? state.aiProvider : "grok");
  const key = readProviderKey(provider);
  if (!key) {
    return { ok: false, needKey: true, error: `Add a ${ai.PROVIDERS[provider].name} API key in Settings.` };
  }
  const history = readJson(historyPath(), []).filter((m) => m.provider === provider);
  const messages = [...history.map((m) => ({ role: m.role, text: m.text })), { role: "user", text: prompt }];
  const model = (state.aiModels && state.aiModels[provider]) || ai.PROVIDERS[provider].model;
  const req = ai.buildRequest(provider, messages.slice(-12), key, model);
  let response;
  try {
    response = await fetch(req.url, {
      method: "POST",
      headers: req.headers,
      body: JSON.stringify(req.body)
    });
  } catch {
    return { ok: false, error: "Could not reach the provider." };
  }
  let json = null;
  try { json = await response.json(); } catch { json = null; }
  const parsed = ai.parseResponse(provider, json || {});
  if (!response.ok || !parsed.ok) {
    const message = parsed.error || `Provider returned ${response.status}`;
    return { ok: false, error: message.replaceAll(key, "••••") };
  }
  recordUsage(provider, parsed);
  appendHistory({ provider, role: "user", text: prompt, at: new Date().toISOString() });
  appendHistory({ provider, role: "assistant", text: parsed.text, at: new Date().toISOString() });
  return {
    ok: true,
    text: parsed.text,
    inputTokens: parsed.inputTokens,
    outputTokens: parsed.outputTokens,
    usageAvailable: parsed.usageAvailable,
    usage: ai.summarizeUsage(readJson(usagePath(), [])),
    history: readJson(historyPath(), [])
  };
}

let agentServer = null;
let agentToken = "";

function agentTokenPath() {
  return path.join(app.getPath("userData"), "agent-token.txt");
}

function ensureAgentToken() {
  const file = agentTokenPath();
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing) return existing;
  } catch { /* create below */ }
  const token = crypto.randomBytes(24).toString("hex");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, token, { mode: 0o600 });
  return token;
}

function publicState() {
  return {
    bar: state.bar,
    widgetsLeft: state.widgetsLeft || [],
    widgetsRight: state.widgetsRight || [],
    timerEnds: state.timerEnds || 0,
    focusEnds: state.focusEnds || 0,
    todos: state.todos || [],
    stash: (state.stash || []).map((f) => ({ name: f.name, path: f.path })),
    aiProvider: state.aiProvider || "grok",
    usage: ai.summarizeUsage(readJson(usagePath(), [])),
    aiInterface: state.aiInterface !== false,
    agentAddress: agentServer?.running ? `${HOST}:${agentServer.port}` : ""
  };
}

async function broadcastState() {
  const wall = await currentWallpaperPath();
  const palette = wall ? paletteFromImage(wall, state.theme) : null;
  const next = withAccess({ ...state, palette, agentAddress: publicState().agentAddress });
  if (barWin && !barWin.isDestroyed()) barWin.webContents.send("state", next);
  if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send("state", next);
  if (viewerWin && !viewerWin.isDestroyed()) viewerWin.webContents.send("state", next);
}

async function syncAgentServer() {
  if (state.aiInterface === false) {
    if (agentServer) await agentServer.stop();
    state.agentAddress = "";
    return;
  }
  agentToken = ensureAgentToken();
  if (!agentServer) {
    agentServer = createAgentServer({
      token: () => agentToken,
      state: async () => ({ ok: true, ...publicState() }),
      addTodo: async (body) => {
        const text = String(body.text || "").trim();
        if (!text) return { ok: false, error: "text is required" };
        state.todos = [{ id: String(Date.now()), text, done: false }, ...(state.todos || [])];
        saveState();
        await broadcastState();
        return { ok: true, todos: state.todos };
      },
      completeTodo: async (body) => {
        const id = String(body.id || "");
        const text = String(body.text || "").trim().toLowerCase();
        let found = false;
        state.todos = (state.todos || []).map((todo) => {
          if ((id && todo.id === id) || (text && todo.text.toLowerCase() === text)) {
            found = true;
            return { ...todo, done: true };
          }
          return todo;
        });
        if (!found) return { ok: false, error: "No matching to-do" };
        saveState();
        await broadcastState();
        return { ok: true, todos: state.todos };
      },
      timer: async (body) => {
        if (body.stop) state.timerEnds = 0;
        else state.timerEnds = Date.now() + Math.max(1, Number(body.minutes) || 10) * 60000;
        saveState();
        await broadcastState();
        return { ok: true, timerEnds: state.timerEnds };
      },
      focus: async (body) => {
        if (body.stop) state.focusEnds = 0;
        else state.focusEnds = Date.now() + Math.max(1, Number(body.minutes) || 25) * 60000;
        saveState();
        await broadcastState();
        return { ok: true, focusEnds: state.focusEnds };
      },
      notify: async (body) => {
        const text = String(body.body || "").trim().slice(0, 80);
        if (!text) return { ok: false, error: "body is required" };
        if (barWin && !barWin.isDestroyed()) {
          barWin.webContents.send("pill-message", {
            from: String(body.from || "Agent").slice(0, 24),
            body: text,
            seconds: 8
          });
        }
        return { ok: true };
      },
      search: async (body) => {
        const query = String(body.query || "").trim();
        const files = await searchFiles(query);
        return { ok: true, query, files: files.files || [], source: files.source };
      },
      ask: async (body) => runAiChat({ provider: body.provider || state.aiProvider, prompt: body.prompt })
    });
  }
  const port = await agentServer.start();
  state.agentAddress = `${HOST}:${port}`;
  fs.writeFileSync(path.join(app.getPath("userData"), "agent-endpoint.json"), JSON.stringify({ host: HOST, port }, null, 2));
}

const previewControls = { volume: 0.38, muted: false, brightness: 70, wifi: true, bluetooth: true, dnd: false, night: false };

function sampleIcon(kind) {
  // Linux cannot read Windows window icons. These drawn marks stand in for the
  // preview only. The Windows helper sends the real window or exe icon.
  const marks = {
    notepad: `<rect x="7" y="4" width="18" height="24" rx="2" fill="#f8fafc"/><path d="M11 11h10M11 16h10M11 21h7" stroke="#64748b" stroke-width="1.6" stroke-linecap="round"/>`,
    explorer: `<path d="M4 12h9l2 3h13v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V12z" fill="#f5c451"/><path d="M4 10a2 2 0 0 1 2-2h6l2 2H6a2 2 0 0 0-2 2z" fill="#ffe08a"/>`,
    browser: `<circle cx="16" cy="16" r="11" fill="#dbeafe"/><circle cx="16" cy="16" r="11" fill="none" stroke="#1d4ed8" stroke-width="1.5"/><path d="M5 16h22M16 5c3.4 3.4 3.4 18.6 0 22M16 5c-3.4 3.4-3.4 18.6 0 22" stroke="#1d4ed8" stroke-width="1.4" fill="none"/>`,
    terminal: `<rect x="4" y="6" width="24" height="20" rx="3" fill="#0f172a"/><path d="M9 13l4 3-4 3M15 20h8" stroke="#86efac" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
    code: `<rect x="4" y="5" width="24" height="22" rx="3" fill="#1e3a8a"/><path d="M13 12l-4 4 4 4M19 12l4 4-4 4" stroke="#bfdbfe" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
    calc: `<rect x="7" y="4" width="18" height="24" rx="3" fill="#e2e8f0"/><rect x="10" y="7" width="12" height="5" rx="1" fill="#334155"/><path d="M11 17h3M18 17h3M11 22h3M18 22h3" stroke="#334155" stroke-width="1.8" stroke-linecap="round"/>`,
    mail: `<rect x="4" y="8" width="24" height="16" rx="2" fill="#eff6ff"/><path d="M5 10l11 8 11-8" stroke="#2563eb" stroke-width="1.8" fill="none" stroke-linecap="round"/>`,
    settings: `<circle cx="16" cy="16" r="4" fill="#e5e7eb"/><path d="M16 5v3M16 24v3M5 16h3M24 16h3M8 8l2 2M22 22l2 2M24 8l-2 2M10 22l-2 2" stroke="#e5e7eb" stroke-width="2" stroke-linecap="round"/>`
  };
  const fill = { notepad: "#3b82f6", explorer: "#d97706", browser: "#0ea5e9", terminal: "#1d4ed8", code: "#2563eb", calc: "#64748b", mail: "#60a5fa", settings: "#475569" }[kind] || "#334155";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="7" fill="${fill}"/>${marks[kind] || ""}</svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

async function mockHelper(cmd, payload = {}) {
  if (cmd === "stats") {
    live.readStats();
    await new Promise((resolve) => setTimeout(resolve, 160));
    return { ...live.readStats(), volume: previewControls.volume, muted: previewControls.muted, brightness: previewControls.brightness };
  }
  if (cmd === "volume") {
    previewControls.volume = Math.max(0, Math.min(1, Number(payload.value) || 0));
    previewControls.muted = false;
    return { volume: previewControls.volume, muted: previewControls.muted };
  }
  if (cmd === "mute") {
    previewControls.muted = !!payload.value;
    return { volume: previewControls.volume, muted: previewControls.muted };
  }
  if (cmd === "brightness") {
    previewControls.brightness = Math.max(0, Math.min(100, Number(payload.value) || 0));
    return { brightness: previewControls.brightness };
  }
  if (cmd === "toggles") {
    return { wifi: previewControls.wifi, bluetooth: previewControls.bluetooth, dnd: previewControls.dnd, night: previewControls.night, detail: "" };
  }
  if (cmd === "toggle") {
    const name = String(payload.name || "");
    if (name in previewControls) previewControls[name] = !!payload.value;
    return { ok: true, state: { wifi: previewControls.wifi, bluetooth: previewControls.bluetooth, dnd: previewControls.dnd, night: previewControls.night, detail: "" } };
  }
  if (cmd === "windows") {
    return {
      sample: true,
      windows: [
        { hwnd: "1", title: "Project notes", process: "notepad", sample: true, foreground: true, icon: sampleIcon("notepad") },
        { hwnd: "2", title: "Downloads", process: "explorer", sample: true, icon: sampleIcon("explorer") },
        { hwnd: "3", title: "Starry Night reference", process: "msedge", sample: true, icon: sampleIcon("browser") },
        { hwnd: "4", title: "Windows PowerShell", process: "powershell", sample: true, icon: sampleIcon("terminal") },
        { hwnd: "5", title: "Taher — bar.js", process: "code", sample: true, icon: sampleIcon("code") }
      ]
    };
  }
  if (cmd === "apps") {
    return {
      apps: [
        { name: "Notepad", target: "notepad", kind: "app", icon: sampleIcon("notepad") },
        { name: "Calculator", target: "calc", kind: "app", icon: sampleIcon("calc") },
        { name: "File Explorer", target: "explorer", kind: "app", icon: sampleIcon("explorer") },
        { name: "Microsoft Edge", target: "msedge", kind: "app", icon: sampleIcon("browser") },
        { name: "Terminal", target: "wt", kind: "app", icon: sampleIcon("terminal") },
        { name: "Mail", target: "outlookmail:", kind: "app", icon: sampleIcon("mail") },
        { name: "Settings", target: "ms-settings:", kind: "app", icon: sampleIcon("settings") }
      ]
    };
  }
  if (cmd === "media") return { playing: false };
  if (cmd === "wallpaper") return { path: "" };
  if (cmd === "notification-access" || cmd === "notification-request") {
    return {
      status: "unavailable",
      detail: "Notification access is needed. This preview is not running on Windows, so Taher cannot read Windows or phone notifications."
    };
  }
  return { ok: true };
}

function reservedBarHeight() {
  // The helper reserves screen pixels. Electron sizes are device-independent,
  // so a scaled display needs the physical bar height or caption buttons stay covered.
  const scale = screen.getPrimaryDisplay().scaleFactor || 1;
  return Math.max(48, Math.round((BAR_H + 12) * scale));
}

function placeBar() {
  if (!barWin) return;
  const display = screen.getPrimaryDisplay();
  const b = display.bounds;
  const height = expanded ? Math.min(b.height - 8, 820) : BAR_H + 8;
  const y = state.bar === "bottom" ? b.y + b.height - height : b.y;
  // Keep the bar inside the display so the end pills are not clipped at the screen edge.
  const width = Math.max(320, b.width);
  const fit = () => {
    barWin.setBounds({ x: b.x, y, width, height });
    const placed = barWin.getBounds();
    const overflow = (placed.x + placed.width) - (b.x + b.width);
    const leftSpill = b.x - placed.x;
    if (overflow > 0 || leftSpill > 0 || placed.width > b.width) {
      barWin.setBounds({
        x: b.x,
        y,
        width: Math.max(320, b.width - Math.max(0, overflow) - Math.max(0, leftSpill)),
        height
      });
    }
  };
  fit();
  reserveLinuxEdge();
}

function reserveLinuxEdge() {
  // The Linux preview has no Windows appbar. A dock strut makes maximized
  // windows leave the bar edge free, which is the layout Windows should match.
  if (process.platform !== "linux" || !barWin || barWin.isDestroyed()) return;
  try {
    const handle = barWin.getNativeWindowHandle();
    const id = handle.length >= 8 ? handle.readBigUInt64LE(0).toString() : String(handle.readUInt32LE(0));
    const display = screen.getPrimaryDisplay();
    const edge = BAR_H + 8;
    const width = Math.min(display.bounds.width, display.size?.width || display.bounds.width);
    const height = display.bounds.height;
    const top = state.bar === "bottom" ? 0 : edge;
    const bottom = state.bar === "bottom" ? edge : 0;
    const strut = state.bar === "bottom"
      ? `0, 0, 0, ${bottom}, 0, 0, 0, 0, 0, 0, 0, ${width - 1}`
      : `0, 0, ${top}, 0, 0, ${width - 1}, 0, 0, 0, 0, 0, 0`;
    execFile("xprop", ["-id", id, "-f", "_NET_WM_WINDOW_TYPE", "32a", "-set", "_NET_WM_WINDOW_TYPE", "_NET_WM_WINDOW_TYPE_DOCK"]);
    execFile("xprop", ["-id", id, "-f", "_NET_WM_STRUT_PARTIAL", "32c", "-set", "_NET_WM_STRUT_PARTIAL", strut]);
    execFile("xprop", ["-id", id, "-f", "_NET_WM_STRUT", "32c", "-set", "_NET_WM_STRUT", state.bar === "bottom" ? `0, 0, 0, ${bottom}` : `0, 0, ${top}, 0`]);
  } catch {
    // The preview still runs if the window manager ignores the strut.
  }
}

function createBar() {
  barWin = new BrowserWindow({
    width: 1200,
    height: BAR_H + 8,
    icon: appIconPath(),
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
  barWin.webContents.on("did-finish-load", () => {
    barReady = true;
    requestShell();
  });
  barWin.on("closed", () => { barWin = null; });
  placeBar();
  // Keep the collapsed bar clickable. Click-through is only used while the
  // hover panel is open, and only over empty parts of that taller window.
  barWin.setIgnoreMouseEvents(false);
}

function sendPanel() {
  if (!pendingPanel || !panelWin || panelWin.isDestroyed()) return;
  panelWin.webContents.send("panel", pendingPanel);
  panelWin.show();
  panelWin.focus();
}

function openPanel(name, extra) {
  pendingPanel = { name, extra };
  if (barWin && !barWin.isDestroyed()) barWin.webContents.send("close-widget");
  if (panelWin && !panelWin.isDestroyed()) {
    sendPanel();
    helperCommand("mode", { start: name === "start", altTab: name === "alttab" });
    return;
  }
  const display = screen.getPrimaryDisplay().bounds;
  panelWin = new BrowserWindow({
    x: display.x,
    y: display.y,
    width: display.width,
    height: display.height,
    icon: appIconPath(),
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
  panelWin.webContents.on("did-finish-load", () => sendPanel());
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

function openViewer() {
  if (viewerWin && !viewerWin.isDestroyed()) {
    viewerWin.show();
    viewerWin.focus();
    return;
  }
  const display = screen.getPrimaryDisplay().bounds;
  const width = Math.min(1100, display.width - 80);
  const height = Math.min(740, display.height - 120);
  viewerWin = new BrowserWindow({
    x: display.x + Math.round((display.width - width) / 2),
    y: display.y + Math.round((display.height - height) / 2),
    width,
    height,
    minWidth: 640,
    minHeight: 420,
    title: "Jarvis desktop",
    icon: appIconPath(),
    autoHideMenuBar: true,
    backgroundColor: "#0b1018",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  });
  viewerWin.loadFile(path.join(__dirname, "..", "src", "viewer.html"));
  viewerWin.on("closed", () => { viewerWin = null; });
}

async function applyShell() {
  placeBar();
  if (state.hideTaskbar && isWin) {
    await helperCommand("hide-taskbar", { bar: state.bar, height: reservedBarHeight() });
  } else {
    await helperCommand("show-taskbar");
    if (isWin) restoreTaskbar();
  }
  if (barWin) barWin.webContents.send("state", state);
}

function requestShell() {
  if (!barReady) return;
  // Hide the taskbar as soon as the bar and the helper are ready.
  // A short fallback still hides it if the helper never reports ready.
  if (isWin && !helperReady) {
    if (!shellTimer) {
      shellTimer = setTimeout(() => {
        shellTimer = null;
        helperReady = true;
        applyShell();
      }, 1200);
    }
    return;
  }
  if (shellTimer) {
    clearTimeout(shellTimer);
    shellTimer = null;
  }
  applyShell();
}

function appIconPath() {
  return path.join(__dirname, "..", "assets", "icon.png");
}

function createTray() {
  const iconPath = appIconPath();
  let image = nativeImage.createFromPath(iconPath);
  if (image.isEmpty()) image = nativeImage.createEmpty();
  tray = new Tray(image.resize({ width: 16, height: 16 }));
  tray.setToolTip("Taher");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Taher settings", click: () => openPanel("settings") },
    { label: "Start search", click: () => openPanel("start") },
    { label: "Spotlight", click: () => openPanel("spotlight") },
    { label: "AI", click: () => openPanel("ai") },
    { label: "Jarvis desktop", click: () => openViewer() },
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

function widgetKeyPath() { return path.join(aiDir(), "widget-keys.json"); }

function loadWidgetKeys() {
  return readJson(widgetKeyPath(), { encrypted: false, keys: {}, hints: {} });
}

function saveWidgetKey(id, key) {
  const widget = widgetById(id);
  if (!widget || widget.source !== "account") return { ok: false };
  const trimmed = String(key || "").trim();
  if (!trimmed) return { ok: false };
  const record = loadWidgetKeys();
  if (safeStorage.isEncryptionAvailable()) {
    record.encrypted = true;
    record.keys[id] = safeStorage.encryptString(trimmed).toString("base64");
  } else {
    record.encrypted = false;
    record.keys[id] = Buffer.from(trimmed, "utf8").toString("base64");
  }
  record.hints[id] = trimmed.length <= 4 ? "••••" : `••••${trimmed.slice(-4)}`;
  writeJson(widgetKeyPath(), record);
  return { ok: true, hint: record.hints[id] };
}

function clearWidgetKey(id) {
  const record = loadWidgetKeys();
  delete record.keys[id];
  delete record.hints[id];
  writeJson(widgetKeyPath(), record);
  return { ok: true };
}

function widgetHints() {
  return loadWidgetKeys().hints || {};
}

async function widgetLocal() {
  const stats = await helperCommand("stats");
  if (!isWin && stats.cpu == null) {
    await new Promise((resolve) => setTimeout(resolve, 180));
    Object.assign(stats, live.readStats());
  }
  const [cpuTop, ramTop, ping, keyboard, gpu] = await Promise.all([
    isWin ? Promise.resolve([]) : live.topProcesses("cpu"),
    isWin ? Promise.resolve([]) : live.topProcesses("mem"),
    isWin ? Promise.resolve({ ok: false, ms: null }) : live.pingHost(),
    isWin ? Promise.resolve("") : live.keyboardLayout(),
    isWin ? Promise.resolve(null) : live.gpuInfo()
  ]);
  const toggles = await helperCommand("toggles");
  return {
    stats,
    toggles,
    cpuTop,
    ramTop,
    ping,
    keyboard,
    gpu,
    awake: awakeId != null && powerSaveBlocker.isStarted(awakeId),
    openMs: Date.now() - appStarted,
    moon: live.moonPhase()
  };
}

async function widgetPublic(kind, payload) {
  try {
    if (kind === "weather") return await live.weatherFor(payload?.city || state.weatherCity);
    if (kind === "currency") return await live.currencyRates();
    if (kind === "coins") return await live.coinPrices();
    if (kind === "stock") return await live.stockQuote(payload?.symbol || state.stockSymbol);
    if (kind === "headlines") return await live.headlines();
    return { ok: false, error: "Unknown request" };
  } catch {
    return { ok: false, error: "Could not load public data" };
  }
}

function paletteFromImage(filePath, theme = "dark") {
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
    // Default capsules stay dark. Light mode uses a pale pill and keeps the wallpaper accent.
    if (theme === "light") {
      const accentMaxLight = Math.max(ar, ag, ab);
      if (accentMaxLight < 90) {
        const lift = 90 / Math.max(1, accentMaxLight);
        ar = Math.min(180, Math.round(ar * lift));
        ag = Math.min(180, Math.round(ag * lift));
        ab = Math.min(180, Math.round(ab * lift));
      }
      return {
        panel: "rgba(244, 247, 252, 0.86)",
        pill: "rgba(248, 250, 253, 0.90)",
        accent: `rgb(${ar}, ${ag}, ${ab})`,
        text: "#142033"
      };
    }
    // Keep capsules dark and opaque. A light wallpaper tint made the old pills muddy.
    const pillR = Math.min(16, Math.round(r * 0.10));
    const pillG = Math.min(20, Math.round(g * 0.10));
    const pillB = Math.min(30, Math.round(b * 0.14));
    const accentMax = Math.max(ar, ag, ab);
    if (accentMax < 140) {
      const lift = 140 / Math.max(1, accentMax);
      ar = Math.min(255, Math.round(ar * lift));
      ag = Math.min(255, Math.round(ag * lift));
      ab = Math.min(255, Math.round(ab * lift));
    }
    return {
      panel: `rgba(${pillR + 4}, ${pillG + 4}, ${pillB + 6}, 0.78)`,
      pill: `rgba(${pillR}, ${pillG}, ${pillB}, 0.90)`,
      accent: `rgb(${ar}, ${ag}, ${ab})`,
      text: "#f7f9fc"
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
  if (wall && wall.path) return wall.path;
  // Linux preview has no Windows wallpaper. Use Starry Night so the bar can be compared with the reference.
  if (!isWin) {
    const preview = path.join(__dirname, "..", "assets", "wallpapers", "starry-night.jpg");
    if (fs.existsSync(preview)) return preview;
  }
  return "";
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => openPanel("settings"));
}

app.whenReady().then(async () => {
  loadState();
  if ((readJson(jarvisInboxPath(), { pending: [] }).pending || []).length) startJarvisPoll();
  applyLoginItem();
  if (isWin && app.isPackaged) {
    const identity = registerIdentity({
      packaged: true,
      resourcesPath: process.resourcesPath,
      execPath: process.execPath
    });
    if (!identity.ok && !identity.skipped) {
      notificationAccess = {
        status: "unspecified",
        detail: "Notification access is needed. Taher could not register its per-user identity package. " + (identity.error || "")
      };
    }
  }
  startHelper();
  stashRestoreTool();
  restoreTaskbar();
  createBar();
  createTray();
  requestShell();
  syncAgentServer().catch((err) => console.error("Taher AI interface failed to start", err.message));

  ipcMain.handle("ready", async () => {
    const wall = await currentWallpaperPath();
    return {
      state: withAccess(state),
      platform: process.platform,
      palette: wall ? paletteFromImage(wall, state.theme) : null,
      wallpapers: ["starry-night.jpg", "great-wave.jpg", "water-lilies.jpg", "irises.jpg"],
      widgetHints: widgetHints(),
      spotlightRegistered,
      startup: {
        enabled: startup.startupWanted(state),
        perUser: true,
        openedAtLogin: startup.openedAtLogin()
      }
    };
  });
  ipcMain.handle("get-state", () => withAccess(state));
  ipcMain.handle("notification-access", async () => refreshNotificationAccess());
  ipcMain.handle("notification-request", async () => {
    if (!isWin) return refreshNotificationAccess();
    const result = await helperCommand("notification-request");
    if (result && result.status) notificationAccess = { status: result.status, detail: result.detail || "" };
    await broadcastState();
    return notificationAccess;
  });
  ipcMain.handle("preview-notification", async (_e, payload) => {
    if (!previewNotificationsEnabled()) return { ok: false, error: "Preview mode is off" };
    await ingestNotification({ ...(payload || {}), preview: true, id: payload?.id || `preview-${Date.now()}` }, true);
    return { ok: true };
  });
  ipcMain.handle("save-state", async (_e, patch) => {
    state = { ...state, ...patch };
    saveState();
    if (patch.spotlightShortcut) registerShortcuts();
    if (patch.searchFolders) fileCache = { at: 0, key: "", files: [] };
    if (patch.aiInterface !== undefined) await syncAgentServer();
    if (patch.desktopUrl !== undefined) {
      state.desktopUrl = allowedDesktopUrl(patch.desktopUrl);
      saveState();
    }
    if (patch.jarvisWebhookUrl !== undefined || patch.jarvisInboxUrl !== undefined) {
      state.jarvisWebhookUrl = String(state.jarvisWebhookUrl || "").trim();
      state.jarvisInboxUrl = String(state.jarvisInboxUrl || "").trim();
      saveState();
    }
    if (patch.theme !== undefined) {
      state.theme = patch.theme === "light" ? "light" : "dark";
      saveState();
    }
    if (patch.autoStart !== undefined) {
      state.autoStart = patch.autoStart !== false;
      saveState();
      applyLoginItem();
    }
    if (patch.bar || patch.hideTaskbar !== undefined || patch.wallpaper || patch.theme) {
      if (patch.wallpaper && patch.wallpaper !== "system") {
        const file = await currentWallpaperPath();
        if (file && isWin) await helperCommand("set-wallpaper", { path: file });
      }
      await applyShell();
    }
    const wall = await currentWallpaperPath();
    const palette = wall ? paletteFromImage(wall, state.theme) : null;
    if (barWin) barWin.webContents.send("state", { ...state, palette });
    if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send("state", { ...state, palette });
    if (viewerWin && !viewerWin.isDestroyed()) viewerWin.webContents.send("state", { ...state, palette });
    return state;
  });
  ipcMain.handle("helper", async (_e, cmd, payload) => helperCommand(cmd, payload));
  ipcMain.handle("widget-hints", () => widgetHints());
  ipcMain.handle("widget-save-key", (_e, payload) => saveWidgetKey(payload?.id, payload?.key));
  ipcMain.handle("widget-clear-key", (_e, id) => clearWidgetKey(id));
  ipcMain.handle("widget-local", () => widgetLocal());
  ipcMain.handle("widget-public", (_e, payload) => widgetPublic(payload?.kind, payload || {}));
  ipcMain.handle("widget-awake", (_e, on) => {
    if (on && (awakeId == null || !powerSaveBlocker.isStarted(awakeId))) {
      awakeId = powerSaveBlocker.start("prevent-display-sleep");
    } else if (!on && awakeId != null && powerSaveBlocker.isStarted(awakeId)) {
      powerSaveBlocker.stop(awakeId);
      awakeId = null;
    }
    return { ok: true, awake: awakeId != null && powerSaveBlocker.isStarted(awakeId) };
  });
  ipcMain.handle("search-files", async (_e, query) => searchFiles(query));
  ipcMain.handle("file-preview", (_e, filePath) => filePreview(filePath));
  ipcMain.handle("ai-status", () => aiStatus());
  ipcMain.handle("ai-save-key", (_e, payload) => saveProviderKey(payload?.provider, payload?.key));
  ipcMain.handle("ai-clear-key", (_e, provider) => clearProviderKey(provider));
  ipcMain.handle("ai-chat", async (_e, payload) => runAiChat(payload || {}));
  ipcMain.handle("jarvis-save-secret", (_e, payload) => saveJarvisSecret(payload?.name, payload?.value));
  ipcMain.handle("jarvis-clear-secret", (_e, name) => clearJarvisSecret(name));
  ipcMain.handle("ai-clear-history", () => {
    writeJson(historyPath(), []);
    return { ok: true, history: [] };
  });
  ipcMain.handle("open-path", async (_e, filePath) => {
    const full = path.resolve(String(filePath || ""));
    if (!full || !fs.existsSync(full)) return { ok: false };
    const err = await shell.openPath(full);
    return { ok: !err, error: err || "" };
  });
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
  ipcMain.on("open-viewer", () => openViewer());
  ipcMain.on("panel-ready", () => sendPanel());
  ipcMain.on("close-panel", () => closePanel());
  ipcMain.on("quit", () => quitApp());

  screen.on("display-metrics-changed", () => placeBar());

  // Backup shortcuts. On Windows the helper also catches the real Win key and Alt+Tab.
  registerShortcuts();
});

app.on("before-quit", () => {
  quitting = true;
  globalShortcut.unregisterAll();
  restoreTaskbar();
  if (agentServer) agentServer.stop();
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
process.on("SIGTERM", () => { restoreTaskbar(); process.exit(0); });
process.on("uncaughtException", (err) => {
  console.error(err);
  restoreTaskbar();
  process.exit(1);
});
process.on("unhandledRejection", (err) => {
  console.error(err);
  restoreTaskbar();
});
