const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { loginExecutable, runCommand, loginItemOptions, startupWanted, openedAtLogin, RUN_KEY, RUN_VALUE } = require("../electron/startup");

test("startup is on unless the saved setting turns it off", () => {
  assert.equal(startupWanted({}), true);
  assert.equal(startupWanted({ autoStart: true }), true);
  assert.equal(startupWanted({ autoStart: false }), false);
});

test("the login item points at the portable exe when that is what was launched", () => {
  assert.equal(loginExecutable({ PORTABLE_EXECUTABLE_FILE: "D:\\Apps\\Taher-Portable-1.0.0.exe" }, "C:\\Temp\\Taher.exe"), "D:\\Apps\\Taher-Portable-1.0.0.exe");
  assert.equal(loginExecutable({}, "C:\\Users\\Justin\\AppData\\Local\\Programs\\Taher\\Taher.exe"), "C:\\Users\\Justin\\AppData\\Local\\Programs\\Taher\\Taher.exe");
});

test("the Run value is a quoted per-user command", () => {
  assert.equal(RUN_VALUE, "Taher");
  assert.equal(runCommand("C:\\Users\\Justin\\AppData\\Local\\Programs\\Taher\\Taher.exe"), "\"C:\\Users\\Justin\\AppData\\Local\\Programs\\Taher\\Taher.exe\" --opened-at-login");
  assert.equal(runCommand("C:\\Taher.exe", []), "\"C:\\Taher.exe\"");
  assert.deepEqual(loginItemOptions(true, "C:\\Taher.exe"), {
    openAtLogin: true,
    path: "C:\\Taher.exe",
    args: ["--opened-at-login"]
  });
  assert.equal(loginItemOptions(false, "C:\\Taher.exe").openAtLogin, false);
});

test("startup stays a per-user HKCU entry and does not target the machine or Winlogon", () => {
  assert.equal(RUN_KEY, "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run");
  assert.equal(RUN_KEY.startsWith("HKCU\\"), true);
  assert.equal(openedAtLogin(["Taher.exe", "--opened-at-login"]), true);
  assert.equal(openedAtLogin(["Taher.exe"]), false);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
  assert.equal(pkg.build.win.requestedExecutionLevel, "asInvoker");
  assert.equal(pkg.build.nsis.perMachine, false);
  assert.equal(pkg.build.nsis.allowElevation, false);
  const installer = fs.readFileSync(path.join(__dirname, "..", "build", "installer.nsh"), "utf8");
  assert.match(installer, /customInstallMode/);
  assert.match(installer, /WriteRegStr HKCU/);
  assert.doesNotMatch(installer, /(?:WriteRegStr|DeleteRegValue|ReadRegStr)\s+HKLM/);
  assert.doesNotMatch(installer, /Winlogon\\/);
  assert.match(installer, /DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "Taher"/);
});
