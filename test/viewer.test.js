const test = require("node:test");
const assert = require("node:assert/strict");
const { allowedDesktopUrl, desktopUrlForMode } = require("../electron/viewer");

test("rejects empty and non-http desktop URLs", () => {
  assert.equal(allowedDesktopUrl(""), "");
  assert.equal(allowedDesktopUrl("javascript:alert(1)"), "");
  assert.equal(allowedDesktopUrl("file:///tmp/vnc.html"), "");
});

test("sets noVNC view_only without dropping the configured address", () => {
  const view = desktopUrlForMode("http://127.0.0.1:6080/vnc.html?autoconnect=1", true);
  const control = desktopUrlForMode("http://127.0.0.1:6080/vnc.html?autoconnect=1", false);
  assert.match(view, /^http:\/\/127\.0\.0\.1:6080\/vnc\.html\?/);
  assert.match(view, /autoconnect=1/);
  assert.match(view, /view_only=true/);
  assert.match(control, /view_only=false/);
});
