const test = require("node:test");
const assert = require("node:assert/strict");
const { extractLoginCode, groupLoginCode } = require("../src/login-code");
const { cleanNotifications, loginCodeFromNotification, rememberNotification } = require("../electron/notifications");

test("login codes are read from spaced, dashed, and plain notification text", () => {
  assert.equal(extractLoginCode("Your verification code is 482913"), "482913");
  assert.equal(extractLoginCode("Your login code is 482 913"), "482913");
  assert.equal(extractLoginCode("Use 482-913 to sign in"), "482913");
  assert.equal(extractLoginCode("G-482913 is your verification code"), "482913");
  assert.equal(extractLoginCode("482913"), "482913");
  assert.equal(extractLoginCode("Meeting at 1530 in room 12"), null);
  assert.equal(extractLoginCode("Call 4155552671 when you arrive"), null);
});

test("a six-digit code is grouped with a gap in the middle", () => {
  assert.deepEqual(groupLoginCode("482913"), ["482", "913"]);
  assert.deepEqual(groupLoginCode("4829"), ["48", "29"]);
  assert.deepEqual(groupLoginCode("48291357"), ["4829", "1357"]);
});

test("sample notifications are removed and a phone alert can carry a login code", () => {
  const cleaned = cleanNotifications([
    { id: "n1", title: "Mail", body: "Your train tickets", time: "2m" },
    { id: "p1", app: "Messages", title: "Bank", body: "Your sign-in code is 482 913", time: "now" }
  ]);
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].id, "p1");
  assert.equal(loginCodeFromNotification(cleaned[0]), "482913");
  const remembered = rememberNotification(cleaned, { id: "p2", app: "Phone Link", title: "Messages", body: "On my way", time: "now" });
  assert.equal(remembered[0].id, "p2");
  assert.equal(remembered.length, 2);
});
