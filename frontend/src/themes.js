// The three looks. Each one also picks its own page layout (see App.jsx).
export const THEMES = {
  cyber: {
    name: "Neon Rot", layoutName: "Side nav + container table", mood: "Flat neon on wet concrete",
    bg: "#0a0a0c", panel: "#111116", panel2: "#17171c", line: "#2d2d36", text: "#e8e6e3", muted: "#9a98a3",
    pageText: "#e8e6e3", pageMuted: "#9a98a3",
    accents: ["#f2e600", "#ff3c5f", "#00e5d4", "#b56cff"], ok: "#00e5d4", danger: "#ff3c5f", blood: "#a1112b", marker: "#ff3c5f",
    head: "'Chakra Petch', sans-serif", body: "'Chakra Petch', sans-serif", bodySize: "14px", hs: 1, track: "0.06em", case: "uppercase",
    panelBg: "#111116", frame: "none", panelShadow: "inset 0 2px 0 #34343f",
    clip: "polygon(0 0, calc(100% - 16px) 0, 100% 16px, 100% 100%, 16px 100%, 0 calc(100% - 16px))",
    clipSm: "polygon(0 0, calc(100% - 8px) 0, 100% 8px, 100% 100%, 0 100%)",
    termBg: "#08080a", termText: "#e8e6e3", termMuted: "#9a98a3", termAccent: "#f2e600", termOk: "#00e5d4", termErr: "#ff5c78",
    bar: "segment", track: "#1c1c22", num: "'Chakra Petch', sans-serif", bigNum: "30px", primaryFg: "#0a0a0c", solidPrimary: true,
    stain: [0.08, 0.0, 0.06], stainOpacity: 0.5, grain: 0.12,
    words: { host: "Host telemetry", machinesTitle: "Machines", machinesHint: "containers are in the table above", storage: "Storage",
      term: "Jack-in shell", log: "Feed", prompt: "mees@rot:~#", on: "live", off: "flatlined" },
  },
  space: {
    name: "Deep Orbit", layoutName: "Mission control + orbit map", mood: "Worn CRTs on a long-haul freighter",
    bg: "#030503", panel: "#081008", panel2: "#0d170d", line: "#24402a", text: "#a8e6a0", muted: "#74a26e",
    pageText: "#a8e6a0", pageMuted: "#74a26e",
    accents: ["#ffb347", "#7fe08a", "#e8e2c8", "#ff6f4f"], ok: "#7fe08a", danger: "#ff6f4f", blood: "#7a1f10", marker: "#ffb347",
    head: "'VT323', monospace", body: "'IBM Plex Mono', monospace", bodySize: "13px", hs: 1.4, track: "0.08em", case: "uppercase",
    panelBg: "#081008", frame: "1px solid #24402a", panelShadow: "inset 0 0 60px rgba(0,0,0,0.7)", clip: "none", clipSm: "none",
    termBg: "#050a05", termText: "#a8e6a0", termMuted: "#74a26e", termAccent: "#ffb347", termOk: "#7fe08a", termErr: "#ff6f4f",
    bar: "gauge", track: "#0f1d10", num: "'VT323', monospace", bigNum: "34px", primaryFg: "#050a05", solidPrimary: false,
    stain: [0.0, 0.03, 0.0], stainOpacity: 0.5, grain: 0.14,
    words: { host: "Life support", machinesTitle: "Selected vessel", machinesHint: "pick one on the orbit plot", storage: "Cargo",
      term: "Comms", log: "Flight log", prompt: "CTRL>", on: "nominal", off: "dark" },
  },
  sh2: {
    name: "Lakeside", layoutName: "Marked-up map + memo stack", mood: "Fog over a quiet lake town, notes left behind",
    bg: "#1b1c18", panel: "#b5a98e", panel2: "#a6997c", line: "#7a6d55", text: "#1f1811", muted: "#33291f",
    pageText: "#d7d2c4", pageMuted: "#a39d8e",
    accents: ["#5c1e08", "#2c2b0a", "#26343f", "#5e0e0e"], ok: "#2c3608", danger: "#5e0e0e", blood: "#5e0e0e", marker: "#7a0c0c",
    head: "'Special Elite', monospace", body: "'Special Elite', monospace", bodySize: "14px", hs: 1, track: "0.02em", case: "none",
    panelBg: "#b5a98e", frame: "1px solid #8a7c62", panelShadow: "inset 0 0 50px rgba(60,40,20,0.5), 0 8px 20px rgba(0,0,0,0.6)",
    clip: "none", clipSm: "none",
    termBg: "#0e0f0c", termText: "#c9c3b2", termMuted: "#8f8a7c", termAccent: "#d0784a", termOk: "#a4ad78", termErr: "#e07060",
    bar: "hatch", track: "#9a8d70", num: "'Special Elite', monospace", bigNum: "24px", primaryFg: "#efe6d0", solidPrimary: true,
    stain: [0.22, 0.10, 0.03], stainOpacity: 0.75, grain: 0.2,
    words: { host: "Host report", machinesTitle: "Memos", machinesHint: "one per machine", storage: "Storage notes",
      term: "Radio", log: "Memos left behind", prompt: "radio >", on: "alive", off: "gone quiet" },
  },
};

const barCss = (bar, c) => ({
  hatch: `repeating-linear-gradient(-45deg, ${c} 0 6px, color-mix(in srgb, ${c} 55%, black) 6px 10px)`,
  segment: `repeating-linear-gradient(90deg, ${c} 0 10px, transparent 10px 13px)`,
  gauge: `repeating-linear-gradient(90deg, ${c} 0 3px, transparent 3px 5px)`,
})[bar] || c;

// CSS custom properties for the page root.
export function themeVars(key, accentIndex) {
  const T = THEMES[key];
  const accent = T.accents[accentIndex] || T.accents[0];
  const accent2 = T.accents[(accentIndex + 1) % 4];
  return {
    "--bg": T.bg, "--panel": T.panel, "--panel2": T.panel2, "--line": T.line, "--text": T.text, "--muted": T.muted,
    "--pageText": T.pageText, "--pageMuted": T.pageMuted, "--pageHead": key === "sh2" ? T.pageText : accent,
    "--accent": accent, "--accent2": accent2, "--ok": T.ok, "--danger": T.danger, "--blood": T.blood, "--marker": T.marker,
    "--head": T.head, "--body": T.body, "--bodySize": T.bodySize, "--hs": T.hs, "--headTrack": T.track, "--headCase": T.case,
    "--headColor": key === "sh2" ? T.text : "var(--accent)",
    "--panelBg": T.panelBg, "--frame": T.frame, "--panelShadow": T.panelShadow, "--clip": T.clip, "--clipSm": T.clipSm,
    "--termBg": T.termBg, "--termText": T.termText, "--termMuted": T.termMuted, "--termAccent": T.termAccent,
    "--barA": barCss(T.bar, accent), "--barB": barCss(T.bar, accent2),
    "--barH": { hatch: "8px", segment: "12px", gauge: "14px" }[T.bar] || "6px",
    "--track": T.track, "--num": T.num, "--bigNum": T.bigNum, "--primaryFg": T.primaryFg,
  };
}
