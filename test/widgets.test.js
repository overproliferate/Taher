const test = require("node:test");
const assert = require("node:assert/strict");
const { WIDGETS } = require("../src/widget-catalog");

const expected = `
polar polar-chart stripe stripe-chart revenue lemon lemon-chart paddle paddle-chart gumroad gumroad-chart dodo dodo-chart shopify shopify-chart
github github-inbox github-activity api api-health resend linear supabase leetcode
ai claude-plan claude codex deepseek gemini grok glm opencode opencode-plan cursor
dub plausible datafast gsc
youtube x instagram tiktok
stopwatch countdown breaks money units picker todo next timeline screentime pomodoro timer todos notes calendar whatsapp
cpu gpu memory net battery uptime awake ping ip dnd night cpu-top ram-top tray keyboard temp toggles brightness theme notices desktop osk day-progress month-progress year-progress battery-ring battery-core battery-dots battery-gauge devices
clocks date clock-world week
sun moon air weather weather-details weather-days weather-glance weather-hours
disk bin snip apps recent search commands
coins stock stocks
wallpaper headlines quote gmail
`.trim().split(/\s+/);

test("catalog contains the 115 requested widgets", () => {
  assert.equal(expected.length, 115);
  assert.equal(WIDGETS.length, 115);
  assert.deepEqual(WIDGETS.map((item) => item.id), expected);
  assert.equal(new Set(WIDGETS.map((item) => item.id)).size, 115);
  for (const item of WIDGETS) {
    assert.ok(item.name);
    assert.ok(item.group);
    assert.ok(["local", "public", "account"].includes(item.source));
  }
});

test("account widgets are marked so a missing key stays not connected", () => {
  const stripe = WIDGETS.find((item) => item.id === "stripe");
  const cpu = WIDGETS.find((item) => item.id === "cpu");
  assert.equal(stripe.source, "account");
  assert.equal(cpu.source, "local");
});

test("a removed widget is no longer treated as placed on the bar", () => {
  const { widgetPlaced } = require("../src/widget-catalog");
  assert.equal(widgetPlaced("stripe", { widgetsLeft: ["cpu", "stripe"], widgetsRight: [] }), true);
  assert.equal(widgetPlaced("stripe", { widgetsLeft: ["cpu"], widgetsRight: ["weather"] }), false);
});

test("filtering widgets hides category groups that have no matching rows", () => {
  const { widgetFilterGroups } = require("../src/widget-catalog");
  const groups = widgetFilterGroups(WIDGETS, "Stripe");
  const finance = groups.find((group) => group.name === "Finance");
  const developer = groups.find((group) => group.name === "Developer");
  assert.deepEqual(finance.rows.map((row) => row.id), ["stripe", "stripe-chart"]);
  assert.equal(finance.hidden, false);
  assert.equal(developer.hidden, true);
  assert.equal(developer.rows.length, 0);
  const cleared = widgetFilterGroups(WIDGETS, "");
  assert.equal(cleared.every((group) => group.hidden === false), true);
  assert.equal(cleared.find((group) => group.name === "Developer").rows.length, 9);
});
