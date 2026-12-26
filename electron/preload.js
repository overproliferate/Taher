const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("taher", {
  ready: () => ipcRenderer.invoke("ready"),
  getState: () => ipcRenderer.invoke("get-state"),
  saveState: (patch) => ipcRenderer.invoke("save-state", patch),
  command: (cmd, payload) => ipcRenderer.invoke("helper", cmd, payload || {}),
  searchFiles: (query) => ipcRenderer.invoke("search-files", query),
  previewFile: (filePath) => ipcRenderer.invoke("file-preview", filePath),
  openPath: (filePath) => ipcRenderer.invoke("open-path", filePath),
  aiStatus: () => ipcRenderer.invoke("ai-status"),
  aiSaveKey: (provider, key) => ipcRenderer.invoke("ai-save-key", { provider, key }),
  aiClearKey: (provider) => ipcRenderer.invoke("ai-clear-key", provider),
  aiChat: (payload) => ipcRenderer.invoke("ai-chat", payload || {}),
  jarvisSaveSecret: (name, value) => ipcRenderer.invoke("jarvis-save-secret", { name, value }),
  jarvisClearSecret: (name) => ipcRenderer.invoke("jarvis-clear-secret", name),
  aiClearHistory: () => ipcRenderer.invoke("ai-clear-history"),
  setIgnore: (ignore) => ipcRenderer.send("set-ignore", ignore),
  setExpanded: (expanded) => ipcRenderer.send("set-expanded", expanded),
  openPanel: (name) => ipcRenderer.send("open-panel", name),
  openViewer: () => ipcRenderer.send("open-viewer"),
  widgetHints: () => ipcRenderer.invoke("widget-hints"),
  widgetSaveKey: (id, key) => ipcRenderer.invoke("widget-save-key", { id, key }),
  widgetClearKey: (id) => ipcRenderer.invoke("widget-clear-key", id),
  widgetLocal: () => ipcRenderer.invoke("widget-local"),
  widgetPublic: (payload) => ipcRenderer.invoke("widget-public", payload || {}),
  widgetAwake: (on) => ipcRenderer.invoke("widget-awake", !!on),
  notificationAccess: () => ipcRenderer.invoke("notification-access"),
  requestNotificationAccess: () => ipcRenderer.invoke("notification-request"),
  previewNotification: (payload) => ipcRenderer.invoke("preview-notification", payload || {}),
  desktopUrlForMode: (url, viewOnly) => {
    try {
      const parsed = new URL(String(url || ""));
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
      parsed.searchParams.set("view_only", viewOnly ? "true" : "false");
      return parsed.toString();
    } catch {
      return "";
    }
  },
  closePanel: () => ipcRenderer.send("close-panel"),
  panelReady: () => ipcRenderer.send("panel-ready"),
  quit: () => ipcRenderer.send("quit"),
  on: (channel, fn) => {
    const allowed = ["state", "helper-event", "panel", "tick", "pill-message", "close-widget", "notification", "jarvis"];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => fn(data));
  }
});
