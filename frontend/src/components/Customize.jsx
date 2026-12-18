import { THEMES } from "../themes.js";

const SWITCHES = [["grime", "Grime"], ["compact", "Compact rows"], ["graphs", "Graphs"], ["storage", "Storage"], ["terminal", "Terminal"]];

export default function Customize({ prefs, setPrefs, onLogout }) {
  const T = THEMES[prefs.theme];
  return (
    <section className="custom" aria-label="Customize">
      <div className="theme-cards">
        {Object.entries(THEMES).map(([k, t]) => {
          const paper = k === "sh2";
          return (
            <button key={k} className="theme-card" aria-pressed={k === prefs.theme} onClick={() => setPrefs({ theme: k, accent: 0 })}
              style={{ background: paper ? t.panel : t.bg, color: paper ? t.text : t.pageText,
                borderColor: k === prefs.theme ? (paper ? t.marker : t.accents[0]) : t.line }}>
              <span className="swatches">{t.accents.map((c) => <span key={c} style={{ background: c }} />)}</span>
              <span style={{ fontFamily: t.head, fontSize: Math.round(20 * t.hs), fontWeight: 700, textTransform: t.case }}>{t.name}</span>
              <span style={{ fontSize: 12, color: paper ? t.muted : t.pageMuted }}>{t.layoutName} · {t.mood}</span>
            </button>
          );
        })}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="small" style={{ color: "var(--pageMuted)" }}>Accent</span>
          {T.accents.map((c, i) => (
            <button key={c} className="swatch" aria-label={`Accent ${i + 1}`} aria-pressed={i === prefs.accent}
              style={{ borderColor: i === prefs.accent ? T.pageText : "transparent" }} onClick={() => setPrefs({ accent: i })}>
              <span style={{ background: c }} />
            </button>
          ))}
        </div>
        {SWITCHES.map(([k, label]) => (
          <button key={k} className="switch" aria-pressed={!!prefs[k]} onClick={() => setPrefs({ [k]: !prefs[k] })}>
            <span className="tr" style={{ background: prefs[k] ? "color-mix(in srgb, var(--accent) 35%, transparent)" : "transparent" }}>
              <span className="kn" style={{ left: prefs[k] ? 18 : 2, background: prefs[k] ? "var(--accent)" : "var(--pageMuted)" }} />
            </span>
            {label}
          </button>
        ))}
        <button className="switch" style={{ marginLeft: "auto", textDecoration: "underline" }} onClick={onLogout}>Log out</button>
      </div>
    </section>
  );
}
