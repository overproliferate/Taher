const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const root = path.join(__dirname, "..");
const requireBinaries = process.env.TAHER_REQUIRE_BINARIES === "1";

function peFile(file) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.subarray(0, 2).toString("ascii"), "MZ", `${file} is not a Windows executable`);
  assert.ok(buf.length > 1024 * 1024, `${file} is too small to be a published build`);
}

test("the Windows workflow builds on windows-latest and uploads the installer artifacts", () => {
  const workflow = fs.readFileSync(path.join(root, ".github", "workflows", "windows-ci.yml"), "utf8");
  assert.match(workflow, /windows-latest/);
  assert.match(workflow, /npm test/);
  assert.match(workflow, /npm run dist/);
  assert.match(workflow, /upload-artifact/);
  assert.match(workflow, /Taher-Setup-1\.0\.0\.exe/);
  assert.match(workflow, /Taher-Portable-1\.0\.0\.exe/);
  assert.equal(/Winlogon|HKLM|system32/i.test(workflow), false);
});

test("published Windows binaries are real executables when a Windows build is present", { skip: process.platform !== "win32" && !requireBinaries }, () => {
  const files = [
    path.join(root, "resources", "helper", "TaherHelper.exe"),
    path.join(root, "resources", "helper", "TaherRestore.exe"),
    path.join(root, "dist", "Taher-Setup-1.0.0.exe"),
    path.join(root, "dist", "Taher-Portable-1.0.0.exe")
  ];
  if (!requireBinaries && files.some((file) => !fs.existsSync(file))) {
    return;
  }
  for (const file of files) {
    assert.equal(fs.existsSync(file), true, `${file} is missing`);
    peFile(file);
  }
});

test("TaherHelper starts and reports ready without hiding the taskbar", { skip: process.platform !== "win32" }, async () => {
  const helper = path.join(root, "resources", "helper", "TaherHelper.exe");
  if (!fs.existsSync(helper)) {
    if (requireBinaries) assert.fail("TaherHelper.exe is missing");
    return;
  }
  const child = spawn(helper, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let output = "";
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`helper did not report ready: ${output}`)), 20000);
    child.stdout.on("data", (chunk) => {
      output += chunk.toString("utf8");
      if (output.includes("\"type\":\"ready\"") || output.includes("\"type\": \"ready\"")) {
        clearTimeout(timer);
        resolve(output);
      }
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("exit", (code) => {
      if (!output.includes("ready")) {
        clearTimeout(timer);
        reject(new Error(`helper exited ${code}: ${output}`));
      }
    });
  });
  child.kill();
  assert.match(ready, /ready/);
  assert.equal(ready.includes("hide-taskbar"), false);
});
