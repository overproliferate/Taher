const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const PACKAGE_NAME = "Taher.Identity";

function identityDir(resourcesPath, packaged) {
  if (packaged) return path.join(resourcesPath, "identity");
  return path.join(__dirname, "..", "resources", "identity");
}

function registerIdentity({ packaged, resourcesPath, execPath }) {
  if (process.platform !== "win32" || !packaged) {
    return { ok: false, skipped: true };
  }
  const dir = identityDir(resourcesPath, packaged);
  const msix = path.join(dir, "Taher.Identity.msix");
  const cer = path.join(dir, "taher-identity.cer");
  const external = path.dirname(execPath);
  if (!fs.existsSync(msix) || !fs.existsSync(cer)) {
    return { ok: false, error: "Identity package is missing" };
  }
  const script = [
    `$ErrorActionPreference = 'Stop'`,
    `Import-Certificate -FilePath '${cer.replace(/'/g, "''")}' -CertStoreLocation Cert:\\CurrentUser\\TrustedPeople | Out-Null`,
    `$existing = Get-AppxPackage -Name '${PACKAGE_NAME}'`,
    `if ($existing) { $existing | Remove-AppxPackage }`,
    `Add-AppxPackage -Path '${msix.replace(/'/g, "''")}' -ExternalLocation '${external.replace(/'/g, "''")}'`
  ].join("; ");
  try {
    execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], {
      windowsHide: true,
      timeout: 60000
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

module.exports = { registerIdentity, PACKAGE_NAME };
