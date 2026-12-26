const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const css = fs.readFileSync(path.join(__dirname, "..", "src", "styles.css"), "utf8");
const widgetView = fs.readFileSync(path.join(__dirname, "..", "src", "widget-view.js"), "utf8");

test("open panels are not pulled under the bar by a negative stage margin", () => {
  const pulled = [...css.matchAll(/body\.(?:panel-open|widget-open)[^{]*\.stage\s*\{[^}]*\}/g)].map((match) => match[0]);
  for (const rule of pulled) {
    assert.equal(/margin-(?:top|bottom)\s*:\s*-/.test(rule), false, rule);
  }
  assert.equal(/margin-top:\s*-52px/.test(css), false);
  assert.equal(/margin-bottom:\s*-52px/.test(css), false);
});

test("a disconnected account pill keeps the widget name and a muted status", () => {
  const vm = require("node:vm");
  const context = { window: {}, console };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", "widget-catalog.js"), "utf8"), context);
  vm.runInContext(widgetView, context);
  for (const id of ["instagram", "stripe", "gmail"]) {
    const html = context.TaherWidgetView.pillLabel(id, {});
    const name = context.TaherWidgets.widgetById(id).name;
    assert.match(html, new RegExp(name));
    assert.match(html, /Not connected/);
    assert.equal(html.includes('class="muted">Not connected'), false);
  }
});

test("a crowded bar tightens, shortens, and uses icons before hiding a widget", () => {
  const bar = fs.readFileSync(path.join(__dirname, "..", "src", "bar.js"), "utf8");
  const fit = bar.slice(bar.indexOf("function fitBar"), bar.indexOf("function renderPanel"));
  const compact = fit.indexOf("bar-compact");
  const short = fit.indexOf("bar-short");
  const icons = fit.indexOf("bar-icons");
  const hide = fit.indexOf("hidden = true");
  assert.ok(compact >= 0 && short > compact && icons > short && hide > icons);
  assert.equal(fit.includes("scrollLeft"), false);
  assert.equal(/\.cluster[^{]*nth-child/.test(css), false);
});

test("the reserved bar height follows display scaling", () => {
  const main = fs.readFileSync(path.join(__dirname, "..", "electron", "main.js"), "utf8");
  assert.match(main, /scaleFactor/);
  assert.match(main, /reservedBarHeight/);
});

test("the Linux preview tray uses drawn app marks instead of letter tiles", () => {
  const main = fs.readFileSync(path.join(__dirname, "..", "electron", "main.js"), "utf8");
  assert.match(main, /sampleIcon\("notepad"\)/);
  assert.equal(main.includes('icon("#3b82f6", "N")'), false);
  assert.equal(main.includes(">N</text>"), false);
});

test("account hover panels use a short not-connected message", () => {
  assert.equal(widgetView.includes("does not invent account figures"), false);
  assert.equal(widgetView.includes("shown only as a short hint"), false);
  assert.match(widgetView, /isn't connected yet/);
});

test("the sound hover panel includes a volume slider and mute", () => {
  const vm = require("node:vm");
  const context = { window: {}, console };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", "widget-catalog.js"), "utf8"), context);
  vm.runInContext(widgetView, context);
  const html = context.TaherWidgetView.panelHtml("volume", {});
  assert.match(html, /id="widget-volume"/);
  assert.match(html, /data-mute=/);
});

test("the weather pill shows the temperature without repeating the center clock", () => {
  const start = widgetView.indexOf('if (id === "weather" || id === "weather-glance")');
  const end = widgetView.indexOf('if (id === "clock")');
  assert.ok(start >= 0 && end > start);
  const branch = widgetView.slice(start, end);
  assert.equal(branch.includes("fmtTime"), false);
  assert.match(branch, /temperature_2m/);
});
