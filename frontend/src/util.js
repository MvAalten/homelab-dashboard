export function fmtBytes(b, digits) {
  if (b == null) return "–";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = b, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  const d = digits ?? (v < 10 && i > 0 ? 1 : 0);
  return `${v.toFixed(d)} ${units[i]}`;
}

export function fmtUptime(s) {
  if (!s) return "–";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

export const pct = (used, total) => (total ? Math.min(100, (used / total) * 100) : 0);

export function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  } catch { /* fall through */ }
  return Promise.reject(new Error("clipboard unavailable"));
}

// The guest's address for a container port: LAN IP, or its Tailscale name.
export const addr = (host, port) => (host ? `${host}:${port}` : null);

export function loadPrefs(defaults) {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem("homelab_prefs") || "{}") }; } catch { return defaults; }
}
export function savePrefs(p) {
  try { localStorage.setItem("homelab_prefs", JSON.stringify(p)); } catch { /* private mode */ }
}
