import { useRef, useState } from "react";
import { fmtBytes, fmtUptime } from "../util.js";
import { Dialog, DialogHead } from "./Bits.jsx";
import { CtButtons, JoinInfo, ctLinks } from "./Containers.jsx";

const ON = "#4fd16b", OFF = "#f0453a";

// Deep Orbit: host as a planet, VMs around it, their containers as moons.
export function OrbitMap({ guests, words, onVessel, onMoon, selectedId, popId }) {
  const n = Math.max(guests.length, 1);
  return (
    <section aria-label="Orbit map" className="pnl a-orbit">
      <div style={{ display: "flex", justifyContent: "space-between" }} className="small muted"><span>Orbit plot · click a vessel or a moon</span></div>
      <div className="orbit-box">
        <div className="orbit-ring" style={{ inset: "9%", border: "1px dashed var(--line)" }} />
        <div className="orbit-ring" style={{ inset: "27%", border: "1px dotted var(--line)" }} />
        {guests.map((g, i) => {
          const deg = -135 + (360 / n) * i;
          return <div key={"l" + g.key} style={{ position: "absolute", left: "50%", top: "50%", width: "38%", height: 0,
            borderTop: `1px dashed ${g.running ? "var(--accent)" : "var(--line)"}`, transformOrigin: "0 0", transform: `rotate(${deg}deg)` }} />;
        })}
        <div className="planet"><strong>PVE</strong><span className="muted" style={{ fontSize: 11 }}>{guests.filter((g) => g.running).length}/{guests.length} lit</span></div>
        {guests.map((g, i) => {
          const a = (-135 + (360 / n) * i) * Math.PI / 180;
          const m = g.containers.length;
          const picked = g.key === selectedId;
          return (
            <div key={g.key} className="vessel" style={{ left: `${50 + 38 * Math.cos(a)}%`, top: `${50 + 38 * Math.sin(a)}%` }}>
              <div className="moon-ring" style={{ position: "absolute", inset: "6%", border: `1px dotted ${g.running ? "var(--line)" : "transparent"}`, borderRadius: "50%" }} />
              {g.containers.map((c, j) => {
                const ang = (-90 + (360 / m) * j) * Math.PI / 180;
                const col = c.on ? (c.game ? "var(--accent2)" : "var(--ok)") : "var(--muted)";
                return <button key={c.id} className="moon" aria-label={`${c.name} · ${c.on ? "on" : "off"}`} title={`${c.name} · ${c.status}`}
                  onClick={() => onMoon(c)}
                  style={{ left: `${50 + 44 * Math.cos(ang)}%`, top: `${50 + 44 * Math.sin(ang)}%`, background: c.on ? col : "var(--panel)",
                    borderColor: col, borderRadius: c.game ? "50%" : 0, outline: popId === c.host + c.id ? "2px solid var(--accent)" : "none", outlineOffset: 2 }} />;
              })}
              <button className="orbit-node" aria-pressed={picked} onClick={() => onVessel(g)}
                style={{ background: picked ? "color-mix(in srgb, var(--accent) 18%, var(--panel))" : "var(--panel)", borderColor: picked ? "var(--accent)" : "var(--line)" }}>
                <strong>{g.name}</strong>
                <span style={{ color: g.running ? "var(--ok)" : "var(--muted)" }}>{g.running ? words.on : words.off} · {m ? `${m} moons` : "no moons"}</span>
              </button>
            </div>
          );
        })}
      </div>
      <div className="legend">
        <span><i style={{ background: "var(--ok)" }} />running</span>
        <span><i style={{ border: "2px solid var(--muted)", boxSizing: "border-box" }} />stopped</span>
        <span><i style={{ background: "var(--accent2)", borderRadius: "50%" }} />round = game server</span>
      </div>
    </section>
  );
}

// Clicking a vessel: its moons in a revolver cylinder you can spin.
export function Revolver({ g, ctx, onClose, onOpen, onShowVessel }) {
  const [spin, setSpin] = useState(0);
  const lastWheel = useRef(0);
  const n = g.containers.length;
  const step = 360 / Math.max(n, 1);
  const sel = n ? ((spin % n) + n) % n : 0;
  const spinTo = (j) => { let d = j - sel; if (d > n / 2) d -= n; if (d < -n / 2) d += n; setSpin(spin + d); };
  const onWheel = (e) => {
    const now = Date.now();
    if (now - lastWheel.current < 160) return;
    lastWheel.current = now;
    setSpin((s) => s + (e.deltaY > 0 ? 1 : -1));
  };
  const cur = g.containers[sel];
  return (
    <Dialog label={g.name} onClose={onClose} wide>
      <DialogHead title={g.name} onClose={onClose}
        sub={`${g.kind} ${g.vmid ?? ""} · ${g.running ? `${ctx.words.on} · up ${fmtUptime(g.uptime)}` : ctx.words.off} · ${g.containers.filter((c) => c.on).length}/${n} running`} />
      {!n && <div style={{ padding: "40px 0", textAlign: "center" }} className="muted">No containers orbit this one. The cylinder is empty.</div>}
      {n > 0 && (
        <div className="cyl-row">
          <button className="btn cyl-btn" aria-label="Spin left" onClick={() => setSpin(spin - 1)} style={{ width: 44, height: 44, padding: 0, color: "var(--accent)" }}>◀</button>
          <div className="cyl" onWheel={onWheel}>
            <span className="cyl-notch" aria-hidden="true" />
            <div className="cyl-body" />
            <div className="cyl-spin" style={{ transform: `rotate(${-spin * step}deg)` }}>
              {g.containers.map((c, j) => {
                const a = (-90 + step * j) * Math.PI / 180;
                const col = c.on ? ON : OFF;
                return (
                  <button key={c.id} className="chamber" aria-label={`${c.name}, ${c.on ? "on" : "off"}`} onClick={() => (j === sel ? onOpen(c) : spinTo(j))}
                    style={{ left: `${50 + 34 * Math.cos(a)}%`, top: `${50 + 34 * Math.sin(a)}%`, borderColor: col, outline: j === sel ? "2px solid var(--accent)" : "none" }}>
                    <span style={{ transform: `rotate(${spin * step}deg)` }}><b>{c.name}</b><i style={{ color: col }}>{c.on ? "on" : "off"}</i></span>
                  </button>
                );
              })}
            </div>
            <div className="hub" style={{ borderColor: cur?.on ? ON : OFF }}>
              <strong>{cur?.name}</strong>
              <span style={{ flex: "none", fontSize: 10.5, color: cur?.on ? ON : OFF }}>{cur?.on ? "on" : "off"} · {sel + 1}/{n}</span>
              <button className="btn sm open" style={{ flex: "none", minHeight: 28, color: "var(--accent)", borderColor: "var(--accent)" }} onClick={() => onOpen(cur)}>Open</button>
            </div>
          </div>
          <button className="btn cyl-btn" aria-label="Spin right" onClick={() => setSpin(spin + 1)} style={{ width: 44, height: 44, padding: 0, color: "var(--accent)" }}>▶</button>
        </div>
      )}
      <div className="legend">
        <span><i style={{ background: ON }} />on</span><span><i style={{ background: OFF }} />off</span>
        <span>spin with ◀ ▶ or the scroll wheel · click a chamber to bring it up, the top one to open it</span>
      </div>
      <div className="actions">
        {g.vmid != null && (g.running ? (
          <>
            <button className="btn" disabled={g.busy} onClick={() => ctx.power(g, "shutdown")}>Shut down</button>
            <button className="btn" disabled={g.busy} onClick={() => ctx.power(g, "reboot")}>Reboot</button>
            <button className="btn danger" disabled={g.busy} onClick={() => ctx.power(g, "stop")}>Force stop</button>
          </>
        ) : <button className="btn primary" disabled={g.busy} onClick={() => ctx.power(g, "start")}>Start</button>)}
        <button className="btn ghost-acc right" onClick={onShowVessel}>Show vessel ↓</button>
      </div>
    </Dialog>
  );
}

export function ContainerPopup({ c, ctx, onClose, onShow }) {
  const links = ctLinks(c);
  return (
    <Dialog label={c.name} onClose={onClose}>
      <DialogHead title={c.name} sub={`${c.image} · ${c.status} · on ${c.host}`} onClose={onClose}
        dot={<span className="dot" style={{ marginTop: 8, background: c.on ? "var(--ok)" : "#555a5f" }} />} />
      <div className="stat3">
        <div><small>CPU</small>{c.on && c.stats ? `${c.stats.cpu.toFixed(1)}%` : "–"}</div>
        <div><small>MEM</small>{c.on && c.stats ? fmtBytes(c.stats.mem) : "–"}</div>
        <div><small>DISK</small>{c.size != null ? fmtBytes(c.size) : "–"}</div>
      </div>
      {c.game && <JoinInfo c={c} ctx={ctx} />}
      {!c.game && links.length > 0 && (
        <div className="links" style={{ fontSize: 12 }}>{links.map((l) => <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" style={{ color: l.color }}>{l.label} {l.addr} ↗</a>)}</div>
      )}
      <div className="actions">
        <CtButtons c={c} ctx={ctx} small={false} />
        <button className="btn" onClick={() => ctx.logs(c)}>Logs</button>
        <button className="btn ghost-acc right" onClick={onShow}>Show in vessel ↓</button>
      </div>
    </Dialog>
  );
}

const NOTES = ["friends play here", "don't touch", "the quiet one", "never again", "who made this?", "listen…"];

// Lakeside: a paper map with running machines circled and stopped ones crossed out.
export function PaperMap({ guests, words }) {
  return (
    <section aria-label="Map" className="pnl map">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span className="map-title">homelab</span><span className="small muted">map · scale unknown</span>
      </div>
      <div className="map-grid">
        <div className="road-v" />
        {guests.map((g, i) => (
          <div key={g.key} className="map-node">
            <strong style={{ fontSize: 15 }}>{g.name}</strong>
            <span className="small muted">{g.kind} {g.vmid ?? ""} · {g.running ? words.on : words.off}</span>
            {g.running ? <span className="circle" aria-hidden="true" /> : <span className="cross" aria-hidden="true">X</span>}
            <span className="note">{g.containers.length ? `${g.containers.filter((c) => c.on).length} of ${g.containers.length} awake` : NOTES[i % NOTES.length]}</span>
          </div>
        ))}
      </div>
      <span className="small muted">Circled: running. Crossed out: off.</span>
    </section>
  );
}

