(function () {
  const catalog = window.TaherWidgets;
  let local = null;
  let hints = {};
  let publicCache = {};
  let stopwatch = { running: false, started: 0, elapsed: 0 };
  let picked = "#6ea0e6";
  let aiInfo = null;

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
  }

  function meta(id) {
    return catalog.widgetById(id) || { id, name: id, source: "local" };
  }

  function fmtTime(d = new Date()) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function remain(ends) {
    const s = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  function meter(value) {
    const n = Math.max(0, Math.min(100, Number(value) || 0));
    return `<span class="bar"><i style="width:${n}%"></i></span>`;
  }

  function connected(id) {
    return !!hints[id];
  }

  function notConnected(item) {
    return `<div class="need">${esc(item.name)} is not connected. Add its key in Settings. Taher does not invent account figures.</div>`;
  }

  function stats() {
    return local?.stats || {};
  }

  function pillLabel(id, state) {
    const item = meta(id);
    const s = stats();
    if (id === "ai") return `<span class="pill-name">AI limits</span>`;
    if (item.source === "account" && !connected(id)) {
      return `<span class="pill-name">${esc(item.name)}</span><span class="muted pill-status">Not connected</span>`;
    }
    if (id === "disk") {
      const d = s.drives?.[0];
      const used = d && d.totalGb ? Math.round((1 - d.freeGb / d.totalGb) * 100) : null;
      if (used == null) return `<span class="pill-name">Disk</span><span class="muted pill-status">Unavailable</span>`;
      return `<b>${used}%</b><span class="muted wide">${Math.round(d.freeGb)} GB</span>${meter(used)}`;
    }
    if (id === "memory") return `<b>${s.memory ?? "–"}%</b>${meter(s.memory)}`;
    if (id === "cpu") return `<b>${s.cpu == null ? "CPU" : s.cpu + "%"}</b>${s.cpu == null ? "" : meter(s.cpu)}`;
    if (id === "net" || id === "network") {
      if (!s.network) return `<b>Off</b>`;
      if (s.netDown == null) return `<b>On</b>`;
      return `<span class="down">↓ ${s.netDown}</span><span class="up">↑ ${s.netUp}</span>`;
    }
    if (id === "battery" || id.startsWith("battery-")) {
      return `<b>${s.battery == null ? "AC" : s.battery + "%"}</b>${s.battery == null ? "" : meter(s.battery)}`;
    }
    if (id === "volume") {
      if (s.volume == null) return `<span>Sound</span>`;
      return `<b>${s.muted ? "Muted" : Math.round(s.volume * 100)}</b>`;
    }
    if (id === "weather" || id === "weather-glance") {
      const temp = publicCache.weather?.current?.temperature_2m;
      return temp == null ? `<span>Weather</span>` : `<b>${Math.round(temp)}°</b>`;
    }
    if (id === "clock") return `<b>${fmtTime()}</b>`;
    if (id === "timer") return `<b>${state.timerEnds > Date.now() ? remain(state.timerEnds) : "Timer"}</b>`;
    if (id === "theme") return `<b>${state.theme === "light" ? "Light" : "Dark"}</b>`;
    if (id === "date") return `<b>${new Date().toLocaleDateString([], { month: "short", day: "numeric" })}</b>`;
    if (id === "day-progress") {
      const now = new Date();
      const pct = Math.round(((now.getHours() * 60 + now.getMinutes()) / 1440) * 100);
      return `<b>${pct}%</b>`;
    }
    return `<span>${esc(item.name)}</span>`;
  }

  function rows(list) {
    return list.map((line) => `<div class="event"><span>${esc(line[0])}</span><span>${esc(line[1])}</span></div>`).join("");
  }

  function panelHtml(id, state) {
    const item = meta(id);
    const s = stats();
    if (id === "ai") {
      const usage = aiInfo?.usage || {};
      const rowsHtml = ["grok", "gemini", "claude", "openai", "jarvis"].map((provider) => {
        const today = usage[provider]?.today;
        const label = { grok: "Grok", gemini: "Gemini", claude: "Claude", openai: "ChatGPT", jarvis: "Jarvis" }[provider];
        if (!today) return `<div class="event"><span>${label}</span><span>No local count yet</span></div>`;
        if (provider === "jarvis") return `<div class="event"><span>${label}</span><span>${today.sent || 0} sent · ${today.replies || 0} replies</span></div>`;
        return `<div class="event"><span>${label}</span><span>${today.requests || 0} requests today</span></div>`;
      }).join("");
      return `<h3>AI limits</h3><p class="date">These are Taher's own counts on this PC. They are not the provider's billing limit.</p>${rowsHtml}<button class="chip" data-open-panel="ai" type="button">Open AI</button>`;
    }
    if (id === "stash") {
      const stash = state.stash || [];
      return `<h3>Stash</h3>${stash.length ? stash.map((file) => `<div class="stash-item"><button class="chip" data-open-stash="${esc(file.path)}" type="button">${esc(file.name)}</button><button class="chip" data-unstash="${esc(file.path)}" type="button">Remove</button></div>`).join("") : `<p class="date">Drop a file on the center pill to stash it.</p>`}`;
    }
    if (item.source === "account") {
      if (!connected(id)) {
        return `<h3>${esc(item.name)}</h3>${notConnected(item)}<p class="date">Save a key for this widget in Settings. The key stays on this PC and is shown only as a short hint.</p><button class="chip" data-open-panel="settings" type="button">Open Settings</button>`;
      }
      if (id === "gmail") {
        return `<h3>Gmail</h3><div class="need">A Gmail key is saved (${esc(hints[id])}). Taher does not read the mailbox or invent an unread count. Open Gmail to see recent mail.</div><button class="chip" data-launch="https://mail.google.com" type="button">Open Gmail</button>`;
      }
      return `<h3>${esc(item.name)}</h3><div class="need">A key is saved (${esc(hints[id])}). Live account figures are shown only when this service returns them. No balance is invented here.</div>`;
    }
    if (id === "cpu") {
      return `<h3>Processor</h3><div class="big">${s.cpu == null ? "Reading…" : s.cpu + "%"}</div><p class="date">Current processor load on this PC.</p>`;
    }
    if (id === "memory") {
      return `<h3>Memory</h3><div class="big">${s.memory ?? "–"}%</div><p class="date">${s.memoryUsedGb ?? "–"} GB used of ${s.memoryTotalGb ?? "–"} GB</p>`;
    }
    if (id === "disk") {
      const drives = s.drives || [];
      return `<h3>Storage</h3>${drives.map((d) => `<div class="event"><span>${esc(d.name)}</span><span>${d.freeGb} GB free of ${d.totalGb} GB</span></div>`).join("") || `<p class="date">Storage reading unavailable.</p>`}`;
    }
    if (id === "net" || id === "network") {
      const addresses = s.addresses || [];
      return `<h3>Network</h3><div class="big">${s.network ? "Connected" : "Offline"}</div><p class="date">${s.netDown == null ? "Transfer speed is not available yet." : `Down ${s.netDown} MB/s · Up ${s.netUp} MB/s`}</p>${addresses.map((a) => `<div class="event"><span>${esc(a.name)}</span><span>${esc(a.address)}</span></div>`).join("")}<button class="chip" data-launch="ms-settings:network" type="button">Open network settings</button>`;
    }
    if (id === "battery" || id.startsWith("battery-")) {
      const left = s.batteryMinutes == null ? "" : ` · about ${s.batteryMinutes} min left`;
      return `<h3>${esc(item.name)}</h3><div class="big">${s.battery == null ? "No battery" : s.battery + "%"}</div><p class="date">${s.battery == null ? "This PC is not reporting a battery." : `${s.charging ? "Charging" : "On battery"}${s.batterySaver ? " · Battery saver on" : ""}${left}`}</p><button class="chip" data-launch="ms-settings:batterysaver" type="button">Open battery settings</button>`;
    }
    if (id === "devices") {
      const devices = s.devices || local?.stats?.devices || [];
      return `<h3>Device batteries</h3>${devices.length ? devices.map((d) => `<div class="event"><span>${esc(d.name)}</span><span>${d.capacity}%</span></div>`).join("") : `<p class="date">No device batteries reported.</p>`}`;
    }
    if (id === "gpu") {
      const gpu = local?.gpu;
      return `<h3>Graphics</h3>${gpu ? `<div class="big">${esc(gpu.name)}</div><p class="date">${gpu.util}% · ${gpu.used} / ${gpu.total} MB</p>` : `<p class="date">Graphics reading unavailable on this PC.</p>`}`;
    }
    if (id === "uptime") {
      const sec = s.uptimeSec;
      const hours = sec == null ? null : Math.floor(sec / 3600);
      const mins = sec == null ? null : Math.floor((sec % 3600) / 60);
      return `<h3>Uptime</h3><div class="big">${hours == null ? "Unavailable" : hours + "h " + mins + "m"}</div>`;
    }
    if (id === "temp") return `<h3>Temperature</h3><div class="big">${s.tempC == null ? "Unavailable" : s.tempC + "°C"}</div>`;
    if (id === "brightness") {
      const value = s.brightness == null ? 70 : s.brightness;
      return `<h3>Brightness</h3><div class="big" id="brightness-readout">${s.brightness == null ? "Unavailable" : s.brightness}</div><input class="widget-range" id="widget-brightness" type="range" min="0" max="100" value="${value}" ${s.brightness == null ? "disabled" : ""} /><p class="date">Drag to change the display brightness when this PC reports it.</p>`;
    }
    if (id === "ip") {
      const list = s.addresses || [];
      return `<h3>Internet address</h3>${list.length ? list.map((a) => `<div class="event"><span>${esc(a.name)}</span><span>${esc(a.address)}</span></div>`).join("") : `<p class="date">No local address found.</p>`}`;
    }
    if (id === "ping") {
      const ping = local?.ping;
      return `<h3>Connection</h3><div class="big">${ping?.ok ? ping.ms + " ms" : "Unavailable"}</div><p class="date">Round trip to 1.1.1.1 when the check can run.</p>`;
    }
    if (id === "keyboard") return `<h3>Keyboard layout</h3><div class="big">${esc(local?.keyboard || "Unavailable")}</div>`;
    if (id === "cpu-top" || id === "ram-top") {
      const list = id === "cpu-top" ? local?.cpuTop : local?.ramTop;
      return `<h3>${esc(item.name)}</h3>${(list || []).map((p) => `<div class="event"><span>${esc(p.name)}</span><span>${id === "cpu-top" ? p.cpu + "%" : p.memoryMb + " MB"}</span></div>`).join("") || `<p class="date">Process list unavailable.</p>`}`;
    }
    if (id === "theme") {
      return `<h3>Light or dark</h3><p class="date">Taher starts in dark mode. The choice is remembered.</p><div class="row-actions"><button class="chip" data-theme="dark" type="button">Dark</button><button class="chip" data-theme="light" type="button">Light</button></div>`;
    }
    if (id === "timer" || id === "countdown") {
      return `<h3>${esc(item.name)}</h3><div class="big">${state.timerEnds > Date.now() ? remain(state.timerEnds) : "Stopped"}</div><div class="row-actions"><button class="chip" data-timer="10" type="button">10 min</button><button class="chip" data-timer="0" type="button">Stop</button></div>`;
    }
    if (id === "pomodoro") {
      return `<h3>Pomodoro</h3><div class="big">${state.focusEnds > Date.now() ? remain(state.focusEnds) : "Ready"}</div><div class="row-actions"><button class="chip" data-focus="25" type="button">25 min</button><button class="chip" data-focus="0" type="button">Stop</button></div>`;
    }
    if (id === "stopwatch") {
      const elapsed = stopwatch.elapsed + (stopwatch.running ? Date.now() - stopwatch.started : 0);
      return `<h3>Stopwatch</h3><div class="big">${remain(Date.now() + elapsed).replace(/^0:/, "")}</div><div class="row-actions"><button class="chip" data-stopwatch="${stopwatch.running ? "stop" : "start"}" type="button">${stopwatch.running ? "Stop" : "Start"}</button><button class="chip" data-stopwatch="reset" type="button">Reset</button></div>`;
    }
    if (id === "todo" || id === "todos") {
      const todos = state.todos || [];
      return `<h3>${esc(item.name)}</h3>${todos.map((t) => `<div class="todo ${t.done ? "done" : ""}"><button data-todo="${esc(t.id)}" type="button">${esc(t.text)}</button></div>`).join("") || `<p class="date">No to-dos.</p>`}`;
    }
    if (id === "notes") return `<h3>Notes</h3><textarea class="ai-prompt" id="widget-notes">${esc(state.notes || "")}</textarea><button class="chip" id="save-notes" type="button">Save note</button>`;
    if (id === "next") {
      const next = (state.events || [])[0];
      return `<h3>Next event</h3><div class="big">${next ? esc(next.title) : "Nothing scheduled"}</div><p class="date">${next ? esc(next.time) : ""}</p>`;
    }
    if (id === "timeline" || id === "calendar") {
      return `<h3>${esc(item.name)}</h3>${(state.events || []).map((e) => `<div class="event"><span>${esc(e.time)}</span><span>${esc(e.title)}</span></div>`).join("") || `<p class="date">No events.</p>`}`;
    }
    if (id === "notices") {
      return `<h3>Notifications</h3>${(state.notifications || []).map((n) => `<div class="note-line"><span><b>${esc(n.title || n.app || "Notification")}</b><small>${esc(n.body || "")}</small></span><span>${esc(n.time || "")}</span></div>`).join("") || `<p class="date">No notifications.</p>`}`;
    }
    if (id === "screentime") {
      const mins = Math.round((local?.openMs || 0) / 60000);
      return `<h3>Screen time</h3><div class="big">${mins} min</div><p class="date">Time Taher has been open in this session. Windows screen time is not read.</p>`;
    }
    if (id === "day-progress" || id === "month-progress" || id === "year-progress") {
      const now = new Date();
      let pct = 0;
      if (id === "day-progress") pct = ((now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400) * 100;
      if (id === "month-progress") pct = ((now.getDate() - 1) / new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()) * 100;
      if (id === "year-progress") {
        const start = new Date(now.getFullYear(), 0, 1);
        const end = new Date(now.getFullYear() + 1, 0, 1);
        pct = ((now - start) / (end - start)) * 100;
      }
      return `<h3>${esc(item.name)}</h3><div class="big">${Math.round(pct)}%</div>`;
    }
    if (id === "clocks" || id === "clock-world") {
      const zone = state.worldZone || "UTC";
      let world = "";
      try { world = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: zone }); } catch { world = "Unknown zone"; }
      return `<h3>${esc(item.name)}</h3><div class="event"><span>Local</span><span>${fmtTime()}</span></div><div class="event"><span>${esc(zone)}</span><span>${esc(world)}</span></div>`;
    }
    if (id === "date" || id === "week") {
      const now = new Date();
      const start = new Date(now);
      start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      const days = names.map((name, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return `<div class="day ${d.toDateString() === now.toDateString() ? "today" : ""}">${name}<b>${d.getDate()}</b></div>`;
      }).join("");
      const week = Math.ceil((((now - new Date(now.getFullYear(), 0, 1)) / 86400000) + new Date(now.getFullYear(), 0, 1).getDay() + 1) / 7);
      return `<h3>${esc(item.name)}</h3><p class="date">Week ${week} · ${now.getFullYear()}</p><div class="week">${days}</div>`;
    }
    if (id === "moon") {
      const moon = local?.moon || {};
      return `<h3>Moon</h3><div class="big">${esc(moon.name || "Unavailable")}</div><p class="date">${moon.age == null ? "" : moon.age + " days into the cycle"}</p>`;
    }
    if (id.startsWith("weather") || id === "sun" || id === "air") {
      const weather = publicCache.weather;
      if (!state.weatherCity) return `<h3>${esc(item.name)}</h3><div class="need">Set a city in Settings to load weather. No temperature is invented.</div>`;
      if (!weather) return `<h3>${esc(item.name)}</h3><p class="date">Loading weather…</p>`;
      if (!weather.ok) return `<h3>${esc(item.name)}</h3><div class="need">${esc(weather.error || "Weather unavailable")}</div>`;
      if (id === "sun") return `<h3>Sunrise and sunset</h3>${rows([["Sunrise", weather.daily?.sunrise?.[0] || "–"], ["Sunset", weather.daily?.sunset?.[0] || "–"]])}`;
      if (id === "air") return `<h3>Air quality</h3><div class="big">${weather.air?.us_aqi ?? "Unavailable"}</div><p class="date">${weather.air?.pm2_5 == null ? "" : "PM2.5 " + weather.air.pm2_5}</p>`;
      if (id === "weather-days") {
        const days = weather.daily?.time || [];
        return `<h3>Forecast</h3>${days.map((day, i) => `<div class="event"><span>${esc(day)}</span><span>${Math.round(weather.daily.temperature_2m_min[i])}° / ${Math.round(weather.daily.temperature_2m_max[i])}°</span></div>`).join("")}`;
      }
      if (id === "weather-hours") {
        const hours = (weather.hourly?.time || []).slice(0, 8);
        return `<h3>Hourly weather</h3>${hours.map((hour, i) => `<div class="event"><span>${esc(hour.slice(11, 16))}</span><span>${Math.round(weather.hourly.temperature_2m[i])}°</span></div>`).join("")}`;
      }
      const cur = weather.current || {};
      return `<h3>${esc(item.name)}</h3><div class="big">${cur.temperature_2m == null ? "–" : Math.round(cur.temperature_2m) + "°"}</div><p class="date">${esc(weather.city)} · feels ${cur.apparent_temperature == null ? "–" : Math.round(cur.apparent_temperature) + "°"} · humidity ${cur.relative_humidity_2m ?? "–"}% · wind ${cur.wind_speed_10m ?? "–"}</p>`;
    }
    if (id === "money") {
      const fx = publicCache.currency;
      if (!fx) return `<h3>Currency</h3><p class="date">Loading rates…</p>`;
      if (!fx.ok) return `<h3>Currency</h3><div class="need">Rates unavailable.</div>`;
      return `<h3>Currency</h3><p class="date">1 USD · ${esc(fx.date || "")}</p>${["EUR", "GBP", "JPY", "CAD"].map((code) => `<div class="event"><span>${code}</span><span>${fx.rates[code] ?? "–"}</span></div>`).join("")}`;
    }
    if (id === "units") return `<h3>Units</h3><p class="date">10 km is 6.2 miles. 20 °C is 68 °F. 1 kg is 2.2 lb.</p>`;
    if (id === "picker") return `<h3>Colour picker</h3><input id="widget-color" type="color" value="${esc(picked)}" /><p class="date">${esc(picked)}</p>`;
    if (id === "coins") {
      const coins = publicCache.coins;
      if (!coins) return `<h3>Coin prices</h3><p class="date">Loading prices…</p>`;
      if (!coins.ok) return `<h3>Coin prices</h3><div class="need">Coin prices unavailable.</div>`;
      return `<h3>Coin prices</h3><div class="event"><span>Bitcoin</span><span>${coins.prices?.bitcoin?.usd ?? "–"} USD</span></div><div class="event"><span>Ethereum</span><span>${coins.prices?.ethereum?.usd ?? "–"} USD</span></div>`;
    }
    if (id === "stock" || id === "stocks") {
      if (!state.stockSymbol && !(state.watchlist || []).length) return `<h3>${esc(item.name)}</h3><div class="need">Set a stock symbol in Settings. No price is invented.</div>`;
      const quote = publicCache.stock;
      if (!quote) return `<h3>${esc(item.name)}</h3><p class="date">Loading quote…</p>`;
      if (!quote.ok) return `<h3>${esc(item.name)}</h3><div class="need">${esc(quote.error || "Quote unavailable")}</div>`;
      return `<h3>${esc(item.name)}</h3><div class="big">${esc(quote.symbol)} ${quote.price}</div><p class="date">${esc(quote.currency)}</p>`;
    }
    if (id === "headlines") {
      const news = publicCache.headlines;
      if (!news) return `<h3>Headlines</h3><p class="date">Loading headlines…</p>`;
      if (!news.ok) return `<h3>Headlines</h3><div class="need">Headlines unavailable.</div>`;
      return `<h3>Headlines</h3>${(news.items || []).map((line) => `<div class="note-line"><span>${esc(line)}</span></div>`).join("")}`;
    }
    if (id === "quote") {
      const lines = [
        "Leave the desk a little clearer than you found it.",
        "One finished thing is worth three half-started ones.",
        "Write the next step down before the day gets loud.",
        "A short break is part of the work.",
        "Keep the bar quiet and the task in front of you."
      ];
      const line = lines[new Date().getDate() % lines.length];
      return `<h3>A line a day</h3><p>${esc(line)}</p>`;
    }
    if (id === "wallpaper") return `<h3>Wallpaper</h3><p class="date">Current choice: ${esc(state.wallpaper || "system")}. Change it in Settings.</p>`;
    if (id === "apps") return `<h3>Apps</h3><p class="date">Open Start search from the bar to launch an app.</p><button class="chip" data-open-panel="start" type="button">Open Start</button>`;
    if (id === "search" || id === "commands") return `<h3>${esc(item.name)}</h3><p class="date">Spotlight finds apps, files, timers, and focus sessions.</p><button class="chip" data-open-panel="spotlight" type="button">Open Spotlight</button>`;
    if (id === "recent") return `<h3>Recently opened</h3><p class="date">Recent files come from the folders Spotlight scans. Open Spotlight to search them.</p>`;
    if (id === "bin") return `<h3>Recycle Bin</h3><button class="chip" data-launch="shell:RecycleBinFolder" type="button">Open Recycle Bin</button>`;
    if (id === "snip") return `<h3>Screenshot</h3><button class="chip" data-launch="ms-screenclip:" type="button">Start screenshot</button>`;
    if (id === "desktop") return `<h3>Show desktop</h3><button class="chip" data-launch="shell:::{3080F90D-D7AD-11D9-BD98-0000947B0257}" type="button">Show desktop</button>`;
    if (id === "osk") return `<h3>On-screen keyboard</h3><button class="chip" data-launch="osk" type="button">Open keyboard</button>`;
    if (id === "dnd") return `<h3>Do not disturb</h3><p class="date">Windows keeps this setting. Taher opens it rather than guessing the current state.</p><button class="chip" data-launch="ms-settings:quiethours" type="button">Open Do not disturb</button>`;
    if (id === "night") return `<h3>Night light</h3><button class="chip" data-launch="ms-settings:nightlight" type="button">Open Night light</button>`;
    if (id === "tray" || id === "toggles") {
      const t = local?.toggles || {};
      const chip = (name, label) => {
        const on = t[name];
        const text = on == null ? label : `${label} ${on ? "On" : "Off"}`;
        return `<button class="chip ${on ? "on" : ""}" data-toggle="${name}" data-on="${on ? "0" : "1"}" type="button">${text}</button>`;
      };
      return `<h3>Quick toggles</h3><div class="toggle-grid">
        ${chip("wifi", "Wi-Fi")}
        ${chip("bluetooth", "Bluetooth")}
        ${chip("dnd", "Do not disturb")}
        ${chip("night", "Night light")}
      </div><p class="date">${esc(t.detail || "Each button changes that Windows setting.")}</p>
      <label class="date">Sound<input class="widget-range" id="widget-volume" type="range" min="0" max="100" value="${s.volume == null ? 0 : Math.round(s.volume * 100)}" /></label>
      <label class="date">Brightness<input class="widget-range" id="widget-brightness" type="range" min="0" max="100" value="${s.brightness == null ? 70 : s.brightness}" /></label>`;
    }
    if (id === "awake") return `<h3>Keep awake</h3><p class="date">${local?.awake ? "The display is being kept awake." : "The display can sleep normally."}</p><button class="chip" data-awake="${local?.awake ? "0" : "1"}" type="button">${local?.awake ? "Allow sleep" : "Keep awake"}</button>`;
    if (id === "breaks") return `<h3>Breaks</h3><p class="date">Start a 5 minute break timer.</p><button class="chip" data-timer="5" type="button">Start break</button>`;
    if (id === "volume") {
      const value = s.volume == null ? 0 : Math.round(s.volume * 100);
      return `<h3>Sound</h3><div class="big" id="volume-readout">${s.volume == null ? "Unavailable" : (s.muted ? "Muted" : value)}</div><input class="widget-range" id="widget-volume" type="range" min="0" max="100" value="${value}" ${s.volume == null ? "disabled" : ""} /><button class="chip" data-mute="${s.muted ? "0" : "1"}" type="button">${s.muted ? "Unmute" : "Mute"}</button>`;
    }
    return `<h3>${esc(item.name)}</h3><p class="date">This widget is on the bar.</p>`;
  }

  async function refreshLocal() {
    local = await window.taher.widgetLocal();
    hints = await window.taher.widgetHints();
    return local;
  }

  async function ensurePublic(id, state) {
    if ((id.startsWith("weather") || id === "sun" || id === "air") && state.weatherCity && !publicCache.weather) {
      publicCache.weather = await window.taher.widgetPublic({ kind: "weather", city: state.weatherCity });
    }
    if (id === "money" && !publicCache.currency) publicCache.currency = await window.taher.widgetPublic({ kind: "currency" });
    if (id === "coins" && !publicCache.coins) publicCache.coins = await window.taher.widgetPublic({ kind: "coins" });
    if ((id === "stock" || id === "stocks") && state.stockSymbol && !publicCache.stock) {
      publicCache.stock = await window.taher.widgetPublic({ kind: "stock", symbol: state.stockSymbol });
    }
    if (id === "headlines" && !publicCache.headlines) publicCache.headlines = await window.taher.widgetPublic({ kind: "headlines" });
  }

  function stopwatchAction(action) {
    if (action === "start" && !stopwatch.running) {
      stopwatch.running = true;
      stopwatch.started = Date.now();
    } else if (action === "stop" && stopwatch.running) {
      stopwatch.elapsed += Date.now() - stopwatch.started;
      stopwatch.running = false;
    } else if (action === "reset") {
      stopwatch = { running: false, started: 0, elapsed: 0 };
    }
  }

  window.TaherWidgetView = {
    meta,
    pillLabel,
    panelHtml,
    refreshLocal,
    ensurePublic,
    stopwatchAction,
    setPicked(value) { picked = value; },
    setAiStatus(info) { aiInfo = info; },
    stats
  };
})();
