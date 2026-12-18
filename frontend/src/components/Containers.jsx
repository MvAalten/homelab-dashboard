import { useEffect, useState } from "react";
import { addr, copyText, fmtBytes } from "../util.js";
import { Dot } from "./Bits.jsx";

const safePath = (p) => (typeof p === "string" && /^\/(?!\/)[^@\s\\]*$/.test(p) ? p : "");

// Links to a container's web UI on LAN and Tailscale.
export function ctLinks(c) {
  if (!c.web || !c.ports.length) return [];
  const port = c.ports[0];
  return [["LAN", c.lan, "var(--accent)"], ["TS", c.tsHost, "var(--accent2)"]]
    .filter(([, host]) => host)
    .map(([label, host, color]) => ({ label, color, addr: addr(host, port), href: `http://${addr(host, port)}${safePath(c.path)}` }));
}

export function CtStats({ c }) {
  const s = c.stats;
  return (
    <>
      <div>{c.on && s ? `${s.cpu.toFixed(1)}%` : "–"}</div>
      <div className="muted">{c.on && s ? fmtBytes(s.mem) : ""}</div>
    </>
  );
}

// Start/stop for normal containers; Save & stop / Force stop for game servers.
export function CtButtons({ c, ctx, small = true }) {
  const cls = small ? "btn sm" : "btn";
  if (!c.vmRunning) return <button className={cls} disabled>VM off</button>;
  if (c.game) {
    return c.on ? (
      <>
        <button className={cls} disabled={c.busy} onClick={() => ctx.ctAction(c, "save-stop")}>Save &amp; stop</button>
        <button className={`${cls} danger`} disabled={c.busy} onClick={() => ctx.ctAction(c, "force-stop")}>Force stop</button>
      </>
    ) : <button className={`${cls} primary`} disabled={c.busy} onClick={() => ctx.ctAction(c, "start")}>Start</button>;
  }
  return c.on
    ? <button className={`${cls} danger`} disabled={c.busy} onClick={() => ctx.ctAction(c, "stop")}>Stop</button>
    : <button className={`${cls} primary`} disabled={c.busy} onClick={() => ctx.ctAction(c, "start")}>Start</button>;
}

// Ports, addresses and password of a game server, loaded when opened.
export function JoinInfo({ c, ctx }) {
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState("");
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState("");
  useEffect(() => {
    let alive = true;
    ctx.joinInfo(c).then((d) => alive && setInfo(d)).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [c.host, c.id]);  // eslint-disable-line react-hooks/exhaustive-deps

  const copy = (key, text) => copyText(text).then(() => { setCopied(key); setTimeout(() => setCopied(""), 1500); })
    .catch(() => setCopied("fail" + key));
  const label = (key) => (copied === key ? "Copied" : copied === "fail" + key ? "Select it" : "Copy");
  if (err) return <div className="join"><span className="problem">{err}</span></div>;
  if (!info) return <div className="join"><span className="muted">Loading…</span></div>;
  const ports = info.ports.length ? info.ports : c.ports;
  const rows = [];
  for (const p of ports.slice(0, 3)) {
    if (c.lan) rows.push({ k: `lan${p}`, label: "LAN", value: addr(c.lan, p), color: "var(--accent)" });
    if (c.tsHost) rows.push({ k: `ts${p}`, label: "Tailscale", value: addr(c.tsHost, p), color: "var(--accent2)" });
  }
  return (
    <div className="join">
      <div className="join-row" style={{ gap: 6 }}>
        <span style={{ width: "auto" }}>Joinable from</span>
        {[["LAN", !!c.lan], ["Tailscale", !!c.tsHost], ["Internet", info.public]].map(([l, ok]) => (
          <span key={l} className={`badge${ok ? " on" : ""}`}>{ok ? "✓" : "✕"} {l}</span>
        ))}
      </div>
      {!rows.length && <span className="muted">No address known yet (no IP for this machine, or no published port).</span>}
      {rows.map((r) => (
        <div key={r.k} className="join-row">
          <span>{r.label}</span><code style={{ color: r.color }}>{r.value}</code>
          <button className="btn sm" onClick={() => copy(r.k, r.value)}>{label(r.k)}</button>
        </div>
      ))}
      <div className="join-row">
        <span>Password</span>
        {info.password ? (
          <>
            <code>{show ? info.password : "•".repeat(12)}</code>
            <button className="btn sm" onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
            <button className="btn sm" onClick={() => copy("pw", info.password)}>{label("pw")}</button>
          </>
        ) : (
          <code className="muted">{info.passwordConfigured ? "set, but empty" : "none (add label homelab.password-env)"}</code>
        )}
      </div>
    </div>
  );
}

// A container row inside a VM card (Deep Orbit and Lakeside).
export function CtRow({ c, ctx, highlight }) {
  const [joinOpen, setJoinOpen] = useState(false);
  const links = ctLinks(c);
  return (
    <div id={`ct-${c.host}-${c.id}`} className={`ct${highlight ? " hl" : ""}`}>
      <Dot on={c.on} small />
      <div className="ct-main">
        <div style={{ fontWeight: 600 }}>{c.name}</div>
        <div className="ct-sub">{c.image} · {c.status}</div>
        {links.length > 0 && (
          <div className="links">{links.map((l) => <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" style={{ color: l.color }}>{l.label} ↗</a>)}</div>
        )}
      </div>
      <div className="ct-stats"><CtStats c={c} />{ctx.prefs.storage && <div className="muted">{c.size != null ? `disk ${fmtBytes(c.size)}` : ""}</div>}</div>
      <div className="actions" style={{ gap: 4 }}>
        <button className="btn sm" style={{ color: "var(--muted)" }} onClick={() => ctx.logs(c)}>Logs</button>
        {!c.game && <CtButtons c={c} ctx={ctx} />}
      </div>
      {c.game && (
        <div className="game-row">
          <CtButtons c={c} ctx={ctx} />
          <button className="btn sm right" style={{ color: "var(--accent)" }} aria-expanded={joinOpen} onClick={() => setJoinOpen(!joinOpen)}>
            {joinOpen ? "Hide join info" : "Join info"}
          </button>
        </div>
      )}
      {c.game && joinOpen && <JoinInfo c={c} ctx={ctx} />}
    </div>
  );
}

// Neon Rot: one table with every container on every machine.
export function ContainerTable({ containers, ctx }) {
  const [open, setOpen] = useState({});
  const live = containers.filter((c) => c.on).length;
  return (
    <section id="sec-ct" aria-label="All containers" className="pnl a-table">
      <div className="row-head"><h2 className="ttl">Containers</h2><span className="small muted">{live} live · {containers.length - live} flatlined</span></div>
      <div className="ct-table">
        <div className="ct-head"><span /><span>Name</span><span>Machine</span><span>CPU</span><span>Mem</span><span>Disk</span><span>Address</span><span>Actions</span></div>
        {containers.map((c) => {
          const link = ctLinks(c)[0];
          const port = c.ports[0];
          return [
            <div key={c.host + c.id} className="ct-row" style={{ borderLeft: `2px solid ${c.on ? "var(--ok)" : "#555a5f"}` }}>
              <Dot on={c.on} small />
              <div style={{ minWidth: 0 }}><div style={{ fontWeight: 600 }}>{c.name}</div><div className="ct-sub" style={{ fontSize: 11 }}>{c.image} · {c.status}</div></div>
              <span className="small muted"><span className="mlab">on </span>{c.host}</span>
              <span className="mono small"><span className="mlab">cpu </span>{c.on && c.stats ? `${c.stats.cpu.toFixed(1)}%` : "–"}</span>
              <span className="mono small"><span className="mlab">mem </span>{c.on && c.stats ? fmtBytes(c.stats.mem) : "–"}</span>
              <span className="mono small muted"><span className="mlab">disk </span>{c.size != null ? fmtBytes(c.size) : "–"}</span>
              <span className="mono" style={{ fontSize: 11.5, minWidth: 0, overflowWrap: "anywhere" }}>
                {link ? <a href={link.href} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>{link.addr} ↗</a>
                  : port && c.lan ? <span style={{ color: "var(--accent)" }}>{addr(c.lan, port)}</span> : <span className="muted">–</span>}
              </span>
              <div className="actions" style={{ gap: 4 }}>
                <button className="btn sm" style={{ color: "var(--muted)" }} onClick={() => ctx.logs(c)}>Logs</button>
                <CtButtons c={c} ctx={ctx} />
                {c.game && <button className="btn sm" style={{ color: "var(--accent)" }} aria-expanded={!!open[c.host + "/" + c.id]}
                  onClick={() => setOpen({ ...open, [c.host + "/" + c.id]: !open[c.host + "/" + c.id] })}>Join</button>}
              </div>
            </div>,
            c.game && open[c.host + "/" + c.id] && <div key={c.host + c.id + "j"} className="ct-join"><JoinInfo c={c} ctx={ctx} /></div>,
          ];
        })}
        {!containers.length && <div className="muted" style={{ padding: 12 }}>No containers found. Tag a VM with "docker" and run the socket proxy on it.</div>}
      </div>
    </section>
  );
}
