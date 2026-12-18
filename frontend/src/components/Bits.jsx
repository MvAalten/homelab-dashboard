import { useEffect, useRef } from "react";

const openDialogs = [];  // stack: only the top one reacts to Escape

export function Bar({ label, value, text, b }) {
  return (
    <div>
      <div className="bar-head"><span>{label}</span><span className="muted mono">{text}</span></div>
      <div className="track"><div className={`fill${b ? " b" : ""}`} style={{ width: `${Math.max(0, Math.min(100, value || 0))}%` }} /></div>
    </div>
  );
}

export const Dot = ({ on, small, color }) => (
  <span className={`dot${small ? " sm" : ""}`} style={{ background: color || (on ? "var(--ok)" : "#555a5f") }} />
);

export function Sparkline({ points, height = 90 }) {
  const vals = (points || []).filter((v) => v != null);
  if (vals.length < 2) return <div style={{ height, background: "var(--track)" }} />;
  const max = Math.max(...vals, 0.05), w = 600, h = 120, step = w / (vals.length - 1);
  const pts = vals.map((v, i) => `${(i * step).toFixed(1)},${(h - (v / max) * (h - 10) - 4).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="CPU usage over the last hour"
      style={{ width: "100%", height, background: "var(--track)", display: "block" }}>
      <polygon points={`0,${h} ${pts} ${w},${h}`} fill="var(--accent)" fillOpacity="0.16" />
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// A modal: backdrop click and Escape close it.
export function Dialog({ label, onClose, wide, children }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const me = {};
    openDialogs.push(me);
    const onKey = (e) => { if (e.key === "Escape" && openDialogs[openDialogs.length - 1] === me) close.current(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); openDialogs.splice(openDialogs.indexOf(me), 1); };
  }, []);
  return (
    <div className="overlay">
      <button type="button" className="backdrop" aria-label="Close" onClick={onClose} />
      <div className={`dialog${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={label}>{children}</div>
    </div>
  );
}

export function DialogHead({ title, sub, onClose, dot }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
      {dot}
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2 className="ttl">{title}</h2>
        {sub && <div className="small muted" style={{ overflowWrap: "anywhere" }}>{sub}</div>}
      </div>
      <button className="x" aria-label="Close" onClick={onClose}>✕</button>
    </div>
  );
}

export function Grime({ T }) {
  const m = `0 0 0 0 ${T.stain[0]}  0 0 0 0 ${T.stain[1]}  0 0 0 0 ${T.stain[2]}  1.8 0 0 0 -0.82`;
  return (
    <>
      <svg className="grime" aria-hidden="true">
        <filter id="dc-grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch" /><feColorMatrix type="saturate" values="0" /></filter>
        <filter id="dc-stain"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.009" numOctaves="4" seed="7" /><feColorMatrix type="matrix" values={m} /></filter>
        <rect width="100%" height="100%" filter="url(#dc-stain)" style={{ mixBlendMode: "multiply", opacity: T.stainOpacity }} />
        <rect width="100%" height="100%" filter="url(#dc-grain)" style={{ mixBlendMode: "overlay", opacity: T.grain }} />
      </svg>
      <div className="fx scan" /><div className="fx fogl" />
    </>
  );
}
