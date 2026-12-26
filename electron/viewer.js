function allowedDesktopUrl(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  let url;
  try { url = new URL(text); } catch { return ""; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "";
  return url.toString();
}

function desktopUrlForMode(raw, viewOnly) {
  const allowed = allowedDesktopUrl(raw);
  if (!allowed) return "";
  const url = new URL(allowed);
  // noVNC reads view_only from the query string. Set it explicitly in both modes.
  url.searchParams.set("view_only", viewOnly ? "true" : "false");
  return url.toString();
}

module.exports = { allowedDesktopUrl, desktopUrlForMode };
