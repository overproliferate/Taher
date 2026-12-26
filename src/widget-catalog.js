const WIDGETS = [
  { id: "polar", name: "Polar", group: "Finance", source: "account" },
  { id: "polar-chart", name: "Polar chart", group: "Finance", source: "account" },
  { id: "stripe", name: "Stripe", group: "Finance", source: "account" },
  { id: "stripe-chart", name: "Stripe chart", group: "Finance", source: "account" },
  { id: "revenue", name: "Total revenue", group: "Finance", source: "account" },
  { id: "lemon", name: "Lemon Squeezy", group: "Finance", source: "account" },
  { id: "lemon-chart", name: "Lemon Squeezy chart", group: "Finance", source: "account" },
  { id: "paddle", name: "Paddle", group: "Finance", source: "account" },
  { id: "paddle-chart", name: "Paddle chart", group: "Finance", source: "account" },
  { id: "gumroad", name: "Gumroad", group: "Finance", source: "account" },
  { id: "gumroad-chart", name: "Gumroad chart", group: "Finance", source: "account" },
  { id: "dodo", name: "Dodo Payments", group: "Finance", source: "account" },
  { id: "dodo-chart", name: "Dodo Payments chart", group: "Finance", source: "account" },
  { id: "shopify", name: "Shopify", group: "Finance", source: "account" },
  { id: "shopify-chart", name: "Shopify chart", group: "Finance", source: "account" },

  { id: "github", name: "GitHub", group: "Developer", source: "account" },
  { id: "github-inbox", name: "GitHub inbox", group: "Developer", source: "account" },
  { id: "github-activity", name: "GitHub activity", group: "Developer", source: "account" },
  { id: "api", name: "Custom API", group: "Developer", source: "account" },
  { id: "api-health", name: "API health", group: "Developer", source: "account" },
  { id: "resend", name: "Resend", group: "Developer", source: "account" },
  { id: "linear", name: "Linear", group: "Developer", source: "account" },
  { id: "supabase", name: "Supabase", group: "Developer", source: "account" },
  { id: "leetcode", name: "LeetCode", group: "Developer", source: "account" },

  { id: "ai", name: "AI limits", group: "AI", source: "account" },
  { id: "claude-plan", name: "Claude plan usage", group: "AI", source: "account" },
  { id: "claude", name: "Claude Code session", group: "AI", source: "account" },
  { id: "codex", name: "Codex usage", group: "AI", source: "account" },
  { id: "deepseek", name: "DeepSeek balance", group: "AI", source: "account" },
  { id: "gemini", name: "Gemini", group: "AI", source: "account" },
  { id: "grok", name: "Grok", group: "AI", source: "account" },
  { id: "glm", name: "GLM", group: "AI", source: "account" },
  { id: "opencode", name: "OpenCode usage", group: "AI", source: "account" },
  { id: "opencode-plan", name: "OpenCode plan usage", group: "AI", source: "account" },
  { id: "cursor", name: "Cursor usage", group: "AI", source: "account" },

  { id: "dub", name: "Dub", group: "Analytics", source: "account" },
  { id: "plausible", name: "Plausible", group: "Analytics", source: "account" },
  { id: "datafast", name: "DataFast", group: "Analytics", source: "account" },
  { id: "gsc", name: "Google Search Console", group: "Analytics", source: "account" },

  { id: "youtube", name: "YouTube", group: "Social", source: "account" },
  { id: "x", name: "X", group: "Social", source: "account" },
  { id: "instagram", name: "Instagram", group: "Social", source: "account" },
  { id: "tiktok", name: "TikTok", group: "Social", source: "account" },

  { id: "stopwatch", name: "Stopwatch", group: "Productivity", source: "local" },
  { id: "countdown", name: "Countdown", group: "Productivity", source: "local" },
  { id: "breaks", name: "Breaks", group: "Productivity", source: "local" },
  { id: "money", name: "Currency", group: "Productivity", source: "public" },
  { id: "units", name: "Units", group: "Productivity", source: "local" },
  { id: "picker", name: "Colour picker", group: "Productivity", source: "local" },
  { id: "todo", name: "To do", group: "Productivity", source: "local" },
  { id: "next", name: "Next event", group: "Productivity", source: "local" },
  { id: "timeline", name: "Day timeline", group: "Productivity", source: "local" },
  { id: "screentime", name: "Screen time", group: "Productivity", source: "local" },
  { id: "pomodoro", name: "Pomodoro", group: "Productivity", source: "local" },
  { id: "timer", name: "Timer", group: "Productivity", source: "local" },
  { id: "todos", name: "To-dos", group: "Productivity", source: "local" },
  { id: "notes", name: "Notes", group: "Productivity", source: "local" },
  { id: "calendar", name: "Calendar", group: "Productivity", source: "local" },
  { id: "whatsapp", name: "WhatsApp", group: "Productivity", source: "account" },

  { id: "cpu", name: "Processor", group: "System", source: "local" },
  { id: "gpu", name: "Graphics", group: "System", source: "local" },
  { id: "memory", name: "Memory", group: "System", source: "local" },
  { id: "net", name: "Network", group: "System", source: "local" },
  { id: "battery", name: "Battery", group: "System", source: "local" },
  { id: "uptime", name: "Uptime", group: "System", source: "local" },
  { id: "awake", name: "Keep awake", group: "System", source: "local" },
  { id: "ping", name: "Connection", group: "System", source: "local" },
  { id: "ip", name: "Internet address", group: "System", source: "local" },
  { id: "dnd", name: "Do not disturb", group: "System", source: "local" },
  { id: "night", name: "Night light", group: "System", source: "local" },
  { id: "cpu-top", name: "Top processor apps", group: "System", source: "local" },
  { id: "ram-top", name: "Top memory apps", group: "System", source: "local" },
  { id: "tray", name: "Tray", group: "System", source: "local" },
  { id: "keyboard", name: "Keyboard layout", group: "System", source: "local" },
  { id: "temp", name: "Temperature", group: "System", source: "local" },
  { id: "toggles", name: "Quick toggles", group: "System", source: "local" },
  { id: "brightness", name: "Brightness", group: "System", source: "local" },
  { id: "theme", name: "Light or dark", group: "System", source: "local" },
  { id: "notices", name: "Notifications", group: "System", source: "local" },
  { id: "desktop", name: "Show desktop", group: "System", source: "local" },
  { id: "osk", name: "On-screen keyboard", group: "System", source: "local" },
  { id: "day-progress", name: "Day progress", group: "System", source: "local" },
  { id: "month-progress", name: "Month progress", group: "System", source: "local" },
  { id: "year-progress", name: "Year progress", group: "System", source: "local" },
  { id: "battery-ring", name: "Battery ring", group: "System", source: "local" },
  { id: "battery-core", name: "Battery core", group: "System", source: "local" },
  { id: "battery-dots", name: "Battery dots", group: "System", source: "local" },
  { id: "battery-gauge", name: "Battery gauge", group: "System", source: "local" },
  { id: "devices", name: "Device batteries", group: "System", source: "local" },

  { id: "clocks", name: "World clocks", group: "Clocks", source: "local" },
  { id: "date", name: "Week and year", group: "Clocks", source: "local" },
  { id: "clock-world", name: "World time", group: "Clocks", source: "local" },
  { id: "week", name: "Seven-day strip", group: "Clocks", source: "local" },

  { id: "sun", name: "Sunrise and sunset", group: "Weather", source: "public" },
  { id: "moon", name: "Moon", group: "Weather", source: "local" },
  { id: "air", name: "Air quality", group: "Weather", source: "public" },
  { id: "weather", name: "Weather", group: "Weather", source: "public" },
  { id: "weather-details", name: "Weather details", group: "Weather", source: "public" },
  { id: "weather-days", name: "Forecast", group: "Weather", source: "public" },
  { id: "weather-glance", name: "Weather at a glance", group: "Weather", source: "public" },
  { id: "weather-hours", name: "Hourly weather", group: "Weather", source: "public" },

  { id: "disk", name: "Storage", group: "Apps and files", source: "local" },
  { id: "bin", name: "Recycle Bin", group: "Apps and files", source: "local" },
  { id: "snip", name: "Screenshot", group: "Apps and files", source: "local" },
  { id: "apps", name: "Apps", group: "Apps and files", source: "local" },
  { id: "recent", name: "Recently opened", group: "Apps and files", source: "local" },
  { id: "search", name: "Search", group: "Apps and files", source: "local" },
  { id: "commands", name: "Commands", group: "Apps and files", source: "local" },

  { id: "coins", name: "Coin prices", group: "Stocks and crypto", source: "public" },
  { id: "stock", name: "Stock", group: "Stocks and crypto", source: "public" },
  { id: "stocks", name: "Watchlist", group: "Stocks and crypto", source: "public" },

  { id: "wallpaper", name: "Wallpaper", group: "Online and mail", source: "local" },
  { id: "headlines", name: "Headlines", group: "Online and mail", source: "public" },
  { id: "quote", name: "A line a day", group: "Online and mail", source: "local" },
  { id: "gmail", name: "Gmail", group: "Online and mail", source: "account" }
];

const WIDGET_BY_ID = Object.fromEntries(WIDGETS.map((item) => [item.id, item]));

function widgetById(id) {
  if (id === "network") return WIDGET_BY_ID.net;
  if (id === "clock") return { id: "clock", name: "Clock", group: "Clocks", source: "local" };
  if (id === "volume") return { id: "volume", name: "Sound", group: "System", source: "local" };
  if (id === "stash") return { id: "stash", name: "Stash", group: "Apps and files", source: "local" };
  return WIDGET_BY_ID[id] || null;
}

function widgetPlaced(id, state) {
  if (!id) return false;
  return (state?.widgetsLeft || []).includes(id) || (state?.widgetsRight || []).includes(id);
}

function widgetFilterGroups(widgets, query) {
  const q = String(query || "").trim().toLowerCase();
  const groups = [];
  for (const item of widgets || []) {
    let group = groups.find((entry) => entry.name === item.group);
    if (!group) {
      group = { name: item.group, rows: [], hidden: false };
      groups.push(group);
    }
    const hay = `${item.name} ${item.id}`.toLowerCase();
    if (!q || hay.includes(q)) group.rows.push(item);
  }
  for (const group of groups) group.hidden = Boolean(q) && group.rows.length === 0;
  return groups;
}

const catalogApi = { WIDGETS, WIDGET_BY_ID, widgetById, widgetPlaced, widgetFilterGroups };
if (typeof module !== "undefined" && module.exports) module.exports = catalogApi;
if (typeof window !== "undefined") window.TaherWidgets = catalogApi;
