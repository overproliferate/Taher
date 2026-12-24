const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_VALUE = "Taher";
const STARTUP_APPROVED_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";

function loginExecutable(env = process.env, execPath = process.execPath) {
  const portable = String(env.PORTABLE_EXECUTABLE_FILE || "").trim();
  if (portable) return portable;
  return execPath;
}

function runCommand(exe, args = ["--opened-at-login"]) {
  const cleaned = String(exe || "").replace(/"/g, "");
  const extra = (args || []).map((arg) => String(arg).replace(/"/g, "")).filter(Boolean).join(" ");
  return extra ? `"${cleaned}" ${extra}` : `"${cleaned}"`;
}

function loginItemOptions(enabled, exe) {
  const on = !!enabled;
  return {
    openAtLogin: on,
    path: exe,
    args: on ? ["--opened-at-login"] : []
  };
}

function startupWanted(state) {
  return state?.autoStart !== false;
}

function openedAtLogin(argv = process.argv) {
  return (argv || []).includes("--opened-at-login");
}

module.exports = {
  RUN_KEY,
  RUN_VALUE,
  STARTUP_APPROVED_KEY,
  loginExecutable,
  runCommand,
  loginItemOptions,
  startupWanted,
  openedAtLogin
};
