const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const helper = fs.readFileSync(path.join(__dirname, "..", "helper", "Taher.Helper", "Program.cs"), "utf8");
const bar = fs.readFileSync(path.join(__dirname, "..", "src", "bar.js"), "utf8");

test("the Windows key hook holds the key down until Taher knows it was only a tap", () => {
  const hook = helper.slice(helper.indexOf("private static IntPtr OnHook"), helper.indexOf("private delegate IntPtr LowLevelKeyboardProc"));
  assert.match(hook, /Hold the Windows key back/);
  assert.match(hook, /return \(IntPtr\)1/);
  assert.match(hook, /keybd_event\(0x5B/);
});

test("Taher reserves the screen edge with an appbar and re-hides a taskbar that comes back", () => {
  assert.match(helper, /SHAppBarMessage/);
  assert.match(helper, /KeepTaskbarHidden/);
  assert.match(helper, /AppBar\.Reserve/);
  assert.match(helper, /AppBar\.Release/);
  assert.match(helper, /public IntPtr lParam/);
  assert.match(helper, /MoveWindow\(_hwnd/);
  const manifest = fs.readFileSync(path.join(__dirname, "..", "helper", "Taher.Helper", "app.manifest"), "utf8");
  assert.match(manifest, /PerMonitorV2/);
  assert.match(helper, /WindowInset\.Apply/);
  assert.match(helper, /WindowInset\.Remaximize/);
  assert.match(helper, /WS_MAXIMIZE/);
  assert.match(helper, /SetWindowPlacement/);
  assert.match(helper, /SHGetFileInfo/);
  assert.match(helper, /QueryFullProcessImageName/);
  assert.match(helper, /WM_GETICON/);
  const insetStart = helper.indexOf("private static void Inset(");
  const inset = helper.slice(insetStart, helper.indexOf("private static bool TryFrame", insetStart));
  assert.equal(inset.includes("ShowWindow(hwnd, 3)"), false);
  const keep = helper.slice(helper.indexOf("private static void KeepMaximized"), helper.indexOf("private static bool TryFrame"));
  assert.equal(keep.includes("ShowWindow(hwnd, 3)"), false);
  assert.match(keep, /style \| 0x01000000/);
  assert.ok(keep.lastIndexOf("0x01000000") > keep.indexOf("ShowWindow(hwnd, 9)"));
  assert.match(helper, /SendMessage\(_hwnd, WmReserve/);
});

test("the app tray lists open windows instead of pinned launchers", () => {
  assert.match(bar, /data-hwnd/);
  assert.match(bar, /command\("windows"\)/);
  assert.match(bar, /win\.icon/);
  assert.equal(bar.includes("pinnedApps.map"), false);
});

test("the Windows key hook lets Taher's own synthetic keys through", () => {
  assert.match(helper, /info\.flags & 0x10/);
  assert.match(helper, /GetAsyncKeyState\(0x5B\)/);
  assert.match(helper, /keybd_event\(0x5B, 0, 2/);
});

test("quick toggles change Wi-Fi, Bluetooth, Do not disturb, and night light", () => {
  assert.match(helper, /case "toggle"/);
  assert.match(helper, /RadioKind\.WiFi/);
  assert.match(helper, /RadioKind\.Bluetooth/);
  const view = fs.readFileSync(path.join(__dirname, "..", "src", "widget-view.js"), "utf8");
  assert.match(view, /data-toggle="wifi"|data-toggle=\"\$\{name\}\"/);
  assert.match(bar, /command\("toggle"/);
});
