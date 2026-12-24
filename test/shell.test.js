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
});

test("the app tray lists open windows instead of pinned launchers", () => {
  assert.match(bar, /data-hwnd/);
  assert.match(bar, /command\("windows"\)/);
  assert.equal(bar.includes("pinnedApps.map"), false);
});
