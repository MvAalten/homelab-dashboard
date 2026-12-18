import { useEffect, useRef, useState } from "react";
import { api, enc } from "../api.js";
import { fmtBytes, fmtUptime, pct } from "../util.js";
import { Bar, Dot, Sparkline } from "./Bits.jsx";
import { CtRow } from "./Containers.jsx";

const typeColor = (t) => (t === "SSD" ? "var(--accent)" : t === "HDD" ? "var(--accent2)" : "var(--muted)");
const typeFill = (t) => (t === "HDD" ? "var(--barB)" : "var(--barA)");

export function HostPanel({ node, words, showGraph }) {
  const [hist, setHist] = useState([]);
  useEffect(() => {
    if (!showGraph || !node) return;
    let alive = true;
    const load = () => api(`/proxmox/${enc(node.node)}/rrd?timeframe=hour`).then((d) => alive && setHist(d.map((p) => p.cpu))).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, [node?.node, showGraph]);
  if (!node) return null;
  const cpu = (node.cpu || 0) * 100;
  const bars = [
    { label: "CPU", big: `${cpu.toFixed(0)}%`, text: `${node.maxcpu} cores`, w: cpu },
    { label: "RAM", big: fmtBytes(node.mem, 1), text: `of ${fmtBytes(node.maxmem)}`, w: pct(node.mem, node.maxmem) },
    { label: "Disk", big: `${pct(node.disk, node.maxdisk).toFixed(0)}%`, text: `${fmtBytes(node.disk)} / ${fmtBytes(node.maxdisk)}`, w: pct(node.disk, node.maxdisk) },
  ];
  return (
    <section id="sec-host" aria-label="Host" className="pnl a-host">
      <div className="row-head">
        <Dot on={node.status === "online"} />
        <h2 className="ttl">{words.host}</h2>
        <span className="right small muted" style={{ whiteSpace: "nowrap" }}>{node.node} · up {fmtUptime(node.uptime)}</span>
      </div>
      <div className="host-stats">
        {bars.map((b) => (
          <div key={b.label} className="host-stat">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
              <span className="small muted">{b.label}</span><span style={{ fontFamily: "var(--num)", fontSize: "var(--bigNum)" }}>{b.big}</span>
            </div>
            <div className="track"><div className="fill" style={{ width: `${b.w}%` }} /></div>
            <div className="mono muted" style={{ marginTop: 4, fontSize: 11 }}>{b.text}</div>
          </div>
        ))}
        {showGraph && (
          <div className="host-graph">
            <span className="small muted">CPU · last hour</span>
            <Sparkline points={hist} />
          </div>
        )}
      </div>
    </section>
  );
}

export function StoragePanel({ pools, words }) {
  return (
    <section id="sec-storage" aria-label="Storage" className="pnl a-storage">
      <h2 className="ttl">{words.storage}</h2>
      <div className="pools">
        {pools.map((p) => (
          <div key={p.name + p.node} className="pool" style={{ opacity: p.offline ? 0.55 : 1 }}>
            <div className="row-head" style={{ gap: 8 }}>
              <span style={{ fontWeight: 600 }}>{p.name}</span>
              <span className="type" style={{ color: typeColor(p.type), borderColor: typeColor(p.type) }}>{p.type || "?"}</span>
              <span className="right mono small muted">{fmtBytes(p.used)} / {fmtBytes(p.total)}</span>
            </div>
            <div className="track"><div className="fill" style={{ width: `${pct(p.used, p.total)}%`, background: typeFill(p.type) }} /></div>
            <span className="small muted">{p.offline ? `offline (${p.status})` : p.by.length ? `Used by ${p.by.join(", ")}` : `${p.plugin || "storage"} · no VM disks`}</span>
          </div>
        ))}
        {!pools.length && <span className="muted">No storage reported.</span>}
      </div>
    </section>
  );
}

export function GuestCard({ g, ctx, showContainers, hl }) {
  const run = g.running;
  const cpu = (g.cpu || 0) * 100;
  return (
    <article className="pnl memo">
      <div className="row-head" style={{ opacity: run ? 1 : 0.65 }}>
        <Dot on={run} />
        <h3 className="ttl" style={{ fontSize: "calc(20px * var(--hs))" }}>{g.name}</h3>
        <span className="chip">{g.kind} {g.vmid}</span>
        {g.dockerTagged && <span className="chip acc">docker · auto</span>}
        <span className="right small muted">{run ? `${ctx.words.on} · ${fmtUptime(g.uptime)}` : ctx.words.off}</span>
      </div>
      <div className="row-head" style={{ gap: 6 }}>
        {g.ip && <span className="addr"><span className="muted">LAN </span>{g.ip}</span>}
        {g.ts && <span className="addr"><span style={{ color: "var(--accent2)" }}>TS </span>{g.ts.name || g.ts.ip}{g.ts.ip ? ` · ${g.ts.ip}` : ""}</span>}
        {!g.ip && run && <span className="small muted">no IP known{g.kind === "VM" ? " (install qemu-guest-agent)" : ""}</span>}
      </div>
      {run && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
          <Bar label="CPU" value={cpu} text={`${cpu.toFixed(1)}% · ${g.maxcpu} cores`} />
          <Bar label="RAM" value={pct(g.mem, g.maxmem)} text={`${fmtBytes(g.mem, 1)} / ${fmtBytes(g.maxmem)}`} b />
        </div>
      )}
      {ctx.prefs.storage && (g.disks.length > 0 || g.usage) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {g.usage && <Bar label="Disk usage" value={pct(g.usage.used, g.usage.total)} text={`${fmtBytes(g.usage.used)} / ${fmtBytes(g.usage.total)}`} />}
          <div className="row-head" style={{ gap: 6 }}>
            {g.disks.map((d) => (
              <span key={d.dev} className="addr" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                {d.dev} <span className="muted">{d.size ? fmtBytes(d.size) : ""} on {d.pool}</span>
                <span className="type" style={{ color: typeColor(d.type), borderColor: typeColor(d.type) }}>{d.type || "?"}</span>
              </span>
            ))}
          </div>
        </div>
      )}
      {g.vmid != null && (
        <div className="actions">
          {run ? (
            <>
              <button className="btn" disabled={g.busy} onClick={() => ctx.power(g, "shutdown")}>Shut down</button>
              <button className="btn" disabled={g.busy} onClick={() => ctx.power(g, "reboot")}>Reboot</button>
              <button className="btn danger" disabled={g.busy} onClick={() => ctx.power(g, "stop")}>Force stop</button>
            </>
          ) : <button className="btn primary" disabled={g.busy} onClick={() => ctx.power(g, "start")}>Start</button>}
        </div>
      )}
      {g.scrawl && <div className="scrawl">{g.scrawl}</div>}
      {g.dockerProblem && <div className="problem">{g.dockerProblem}</div>}
      {g.dockerErrors.map((e) => <div key={e} className="problem">{e}</div>)}
      {showContainers && g.containers.length > 0 && (
        <div className="cts">
          <div className="small muted" style={{ display: "flex", justifyContent: "space-between", textTransform: "uppercase", letterSpacing: ".08em", fontSize: 11 }}>
            <span>containers</span><span>{g.containers.filter((c) => c.on).length}/{g.containers.length} running</span>
          </div>
          {g.containers.map((c) => <CtRow key={c.id} c={c} ctx={ctx} highlight={hl === `${c.host}/${c.id}`} />)}
        </div>
      )}
    </article>
  );
}

export function CyberNav({ counts, cpu }) {
  const items = [["Host", "#sec-host", `${cpu}%`], ["Containers", "#sec-ct", `${counts.ctOn}/${counts.ctAll}`],
    ["Machines", "#sec-vm", `${counts.vmOn}/${counts.vmAll}`], ["Storage", "#sec-storage", ""], ["Shell", "#sec-term", "›"], ["Feed", "#sec-log", ""]];
  return (
    <nav aria-label="Sections" className="nav a-nav">
      <div style={{ padding: "0 18px 14px", fontSize: 11, letterSpacing: ".2em", color: "var(--muted)", textTransform: "uppercase" }}>// node: pve</div>
      {items.map(([label, href, count], i) => <a key={label} href={href} className={i === 1 ? "on" : ""}>{label}<span>{count}</span></a>)}
      <div style={{ marginTop: "auto", padding: "18px 18px 0", display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--muted)" }}>
        <span>TAILNET <strong style={{ color: "var(--accent)" }}>{counts.tsOn ?? "off"}</strong></span>
      </div>
    </nav>
  );
}

export function ActivityPanel({ items, words }) {
  return (
    <section id="sec-log" aria-label="Activity" className="pnl a-log" style={{ gap: 6 }}>
      <h2 className="ttl" style={{ marginBottom: 4 }}>{words.log}</h2>
      {items.slice(0, 8).map((e, i) => (
        <div key={i} style={{ display: "flex", gap: 12, alignItems: "baseline", fontSize: 13, padding: "5px 0", borderBottom: "1px solid var(--line)" }}>
          <span className="mono muted" style={{ fontSize: 12, minWidth: 44 }}>{new Date(e.time * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
          <span style={{ color: e.ok ? undefined : "var(--danger)" }}>{e.text}</span>
        </div>
      ))}
      {!items.length && <span className="muted small">Nothing done from the dashboard yet.</span>}
    </section>
  );
}

const SHORTCUTS = ["status", "vms", "cts", "disk", "genpass 24", "clear"];

export function Terminal({ words, lines, run }) {
  const [cmd, setCmd] = useState("");
  const out = useRef(null);
  useEffect(() => { if (out.current) out.current.scrollTop = out.current.scrollHeight; }, [lines]);
  const color = { cmd: "var(--termAccent)", ok: "var(--ok)", err: "var(--danger)", muted: "var(--termMuted)" };
  return (
    <section id="sec-term" aria-label="Terminal" className="term a-term">
      <div className="row-head"><h2>{words.term}</h2><span className="small" style={{ color: "var(--termMuted)" }}>dashboard commands only · type help</span></div>
      <div className="actions" style={{ gap: 6 }}>
        {SHORTCUTS.map((s) => <button key={s} className="sc" onClick={() => run(s)}><span style={{ color: "var(--termAccent)" }}>› </span>{s}</button>)}
      </div>
      <div ref={out} role="log" aria-label="Terminal output" className="term-out">
        {lines.map((l, i) => <div key={i} style={{ color: color[l.k] || "var(--termText)" }}>{l.t}</div>)}
      </div>
      <label className="term-in">
        <span style={{ color: "var(--termAccent)" }}>{words.prompt}</span>
        <span className="sr">Command</span>
        <input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="type help" spellCheck="false" autoComplete="off"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); run(e.currentTarget.value); setCmd(""); } }} />
      </label>
    </section>
  );
}
