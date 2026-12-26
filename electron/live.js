const fs = require("fs");
const os = require("os");
const { execFile } = require("child_process");

let prevCpu = null;
let prevNet = null;

function cpuPercent() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  let percent = null;
  if (prevCpu && total > prevCpu.total) {
    const idleDelta = idle - prevCpu.idle;
    const totalDelta = total - prevCpu.total;
    percent = Math.max(0, Math.min(100, Math.round(100 * (1 - idleDelta / totalDelta))));
  }
  prevCpu = { idle, total };
  return percent;
}

function readBattery() {
  try {
    const root = "/sys/class/power_supply";
    if (!fs.existsSync(root)) return { battery: null, charging: false, devices: [] };
    const devices = [];
    let battery = null;
    let charging = false;
    for (const name of fs.readdirSync(root)) {
      const dir = `${root}/${name}`;
      let type = "";
      let capacity = null;
      let status = "";
      try { type = fs.readFileSync(`${dir}/type`, "utf8").trim(); } catch { /* skip */ }
      try { capacity = Number(fs.readFileSync(`${dir}/capacity`, "utf8").trim()); } catch { /* skip */ }
      try { status = fs.readFileSync(`${dir}/status`, "utf8").trim(); } catch { /* skip */ }
      if (Number.isFinite(capacity)) devices.push({ name, type, capacity, status });
      if (type === "Battery" && battery == null && Number.isFinite(capacity)) {
        battery = capacity;
        charging = status === "Charging" || status === "Full";
      }
    }
    return { battery, charging, devices };
  } catch {
    return { battery: null, charging: false, devices: [] };
  }
}

function readDisk() {
  try {
    const stat = fs.statfsSync("/");
    const totalGb = (stat.blocks * stat.bsize) / 1024 / 1024 / 1024;
    const freeGb = (stat.bavail * stat.bsize) / 1024 / 1024 / 1024;
    return [{ name: "/", freeGb: Math.round(freeGb * 10) / 10, totalGb: Math.round(totalGb * 10) / 10 }];
  } catch {
    return [];
  }
}

function readNetwork() {
  try {
    const text = fs.readFileSync("/proc/net/dev", "utf8");
    let rx = 0;
    let tx = 0;
    let up = false;
    for (const line of text.split("\n").slice(2)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 10) continue;
      const name = parts[0].replace(":", "");
      if (name === "lo") continue;
      rx += Number(parts[1]) || 0;
      tx += Number(parts[9]) || 0;
      up = true;
    }
    const now = Date.now();
    let netDown = null;
    let netUp = null;
    if (prevNet && now > prevNet.at) {
      const seconds = (now - prevNet.at) / 1000;
      netDown = Math.max(0, (rx - prevNet.rx) / seconds / 1024 / 1024);
      netUp = Math.max(0, (tx - prevNet.tx) / seconds / 1024 / 1024);
    }
    prevNet = { rx, tx, at: now };
    return {
      network: up,
      netDown: netDown == null ? null : Math.round(netDown * 10) / 10,
      netUp: netUp == null ? null : Math.round(netUp * 10) / 10
    };
  } catch {
    return { network: false, netDown: null, netUp: null };
  }
}

function readTemp() {
  try {
    const root = "/sys/class/thermal";
    if (!fs.existsSync(root)) return null;
    for (const name of fs.readdirSync(root)) {
      const file = `${root}/${name}/temp`;
      if (!fs.existsSync(file)) continue;
      const raw = Number(fs.readFileSync(file, "utf8").trim());
      if (Number.isFinite(raw) && raw > 0) return Math.round(raw > 200 ? raw / 1000 : raw);
    }
  } catch { /* unavailable */ }
  return null;
}

function localAddresses() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const [name, list] of Object.entries(nets)) {
    for (const item of list || []) {
      if (item.internal) continue;
      if (item.family === "IPv4" || item.family === 4) out.push({ name, address: item.address });
    }
  }
  return out;
}

function readStats() {
  const total = os.totalmem();
  const free = os.freemem();
  const used = total - free;
  const battery = readBattery();
  const net = readNetwork();
  return {
    cpu: cpuPercent(),
    memory: Math.round((used / total) * 100),
    memoryUsedGb: Math.round((used / 1024 / 1024 / 1024) * 10) / 10,
    memoryTotalGb: Math.round((total / 1024 / 1024 / 1024) * 10) / 10,
    battery: battery.battery,
    charging: battery.charging,
    batterySaver: false,
    devices: battery.devices,
    drives: readDisk(),
    network: net.network,
    netDown: net.netDown,
    netUp: net.netUp,
    volume: null,
    muted: false,
    brightness: null,
    uptimeSec: Math.round(os.uptime()),
    tempC: readTemp(),
    addresses: localAddresses(),
    hostname: os.hostname()
  };
}

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 2500 }, (err, stdout) => {
      resolve(err ? "" : String(stdout || ""));
    });
  });
}

async function topProcesses(sort) {
  const flag = sort === "mem" ? "-rss" : "-pcpu";
  const text = await run("ps", ["-eo", "pcpu,rss,comm", "--sort", flag]);
  return text.split("\n").slice(1, 6).map((line) => {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 3) return null;
    return {
      cpu: Number(parts[0]),
      memoryMb: Math.round((Number(parts[1]) || 0) / 1024),
      name: parts.slice(2).join(" ")
    };
  }).filter(Boolean);
}

async function pingHost() {
  const started = Date.now();
  const text = await run("ping", ["-c", "1", "-W", "2", "1.1.1.1"]);
  if (!text) return { ok: false, ms: null };
  const match = text.match(/time=([\d.]+)/);
  return { ok: true, ms: match ? Number(match[1]) : Date.now() - started };
}

async function keyboardLayout() {
  const text = await run("setxkbmap", ["-query"]);
  const match = text.match(/layout:\s+(\S+)/);
  return match ? match[1] : "";
}

async function gpuInfo() {
  const text = await run("nvidia-smi", ["--query-gpu=name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"]);
  if (!text.trim()) return null;
  const [name, util, used, total] = text.trim().split(",").map((part) => part.trim());
  return { name, util: Number(util), used: Number(used), total: Number(total) };
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

async function weatherFor(city) {
  const name = String(city || "").trim();
  if (!name) return { ok: false, needCity: true };
  const geo = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1`);
  const place = geo?.results?.[0];
  if (!place) return { ok: false, error: "City not found" };
  const lat = place.latitude;
  const lon = place.longitude;
  const forecast = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=5`);
  let air = null;
  try {
    air = await fetchJson(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5`);
  } catch { air = null; }
  return {
    ok: true,
    city: place.name,
    country: place.country || "",
    current: forecast.current || null,
    hourly: forecast.hourly || null,
    daily: forecast.daily || null,
    air: air?.current || null
  };
}

async function currencyRates() {
  const data = await fetchJson("https://api.frankfurter.app/latest?from=USD");
  return { ok: true, base: data.base, date: data.date, rates: data.rates || {} };
}

async function coinPrices() {
  const data = await fetchJson("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd");
  return { ok: true, prices: data };
}

async function stockQuote(symbol) {
  const sym = String(symbol || "").trim().toUpperCase();
  if (!sym) return { ok: false, needSymbol: true };
  const data = await fetchJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=1d`);
  const meta = data?.chart?.result?.[0]?.meta;
  if (!meta || meta.regularMarketPrice == null) return { ok: false, error: "Quote unavailable" };
  return {
    ok: true,
    symbol: meta.symbol || sym,
    price: meta.regularMarketPrice,
    currency: meta.currency || "",
    previous: meta.chartPreviousClose ?? null
  };
}

async function headlines() {
  const response = await fetch("https://feeds.bbci.co.uk/news/rss.xml");
  if (!response.ok) throw new Error(String(response.status));
  const xml = await response.text();
  const items = [...xml.matchAll(/<item>[\s\S]*?<title><!\[CDATA\[(.*?)\]\]><\/title>|<item>[\s\S]*?<title>(.*?)<\/title>/g)]
    .map((match) => (match[1] || match[2] || "").trim())
    .filter(Boolean)
    .slice(0, 6);
  return { ok: true, items };
}

function moonPhase(date = new Date()) {
  const synodic = 29.530588853;
  const known = Date.UTC(2000, 0, 6, 18, 14, 0);
  const days = (date.getTime() - known) / 86400000;
  const age = ((days % synodic) + synodic) % synodic;
  const names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
  const index = Math.round(age / (synodic / 8)) % 8;
  return { age: Math.round(age * 10) / 10, name: names[index] };
}

module.exports = {
  readStats,
  topProcesses,
  pingHost,
  keyboardLayout,
  gpuInfo,
  weatherFor,
  currencyRates,
  coinPrices,
  stockQuote,
  headlines,
  moonPhase
};
