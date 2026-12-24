const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("taher", {
  ready: () => ipcRenderer.invoke("ready"),
  getState: () => ipcRenderer.invoke("get-state"),
  saveState: (patch) => ipcRenderer.invoke("save-state", patch),
  command: (cmd, payload) => ipcRenderer.invoke("helper", cmd, payload || {}),
  setIgnore: (ignore) => ipcRenderer.send("set-ignore", ignore),
  setExpanded: (expanded) => ipcRenderer.send("set-expanded", expanded),
  openPanel: (name) => ipcRenderer.send("open-panel", name),
  closePanel: () => ipcRenderer.send("close-panel"),
  panelReady: () => ipcRenderer.send("panel-ready"),
  quit: () => ipcRenderer.send("quit"),
  on: (channel, fn) => {
    const allowed = ["state", "helper-event", "panel", "tick"];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => fn(data));
  }
});
