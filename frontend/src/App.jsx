import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, AuthError, clearToken, enc } from "./api.js";
import { THEMES, themeVars } from "./themes.js";
import { loadPrefs, savePrefs } from "./util.js";
import { Dialog, DialogHead, Grime } from "./components/Bits.jsx";
import Header from "./components/Headers.jsx";
import Customize from "./components/Customize.jsx";
import Login from "./components/Login.jsx";
import { ContainerTable } from "./components/Containers.jsx";
import { ActivityPanel, CyberNav, GuestCard, HostPanel, StoragePanel, Terminal } from "./components/Panels.jsx";
import { ContainerPopup, OrbitMap, PaperMap, Revolver } from "./components/Maps.jsx";

const DEFAULT_PREFS = { theme: "cyber", accent: 0, grime: true, compact: false, graphs: true, storage: true, terminal: true, customize: false };
const CONFIRM = {
  shutdown: (n) => `Shut down ${n}? Everything running in it goes offline.`,
  reboot: (n) => `Reboot ${n}?`,
  stop: (n) => `FORCE stop ${n}? Like pulling the power cable — unsaved data can be lost.`,
};
const CT_CONFIRM = {
  stop: (n) => `Stop ${n}?`,
  "force-stop": (n) => `Force stop ${n} WITHOUT saving? Progress since the last save is lost.`,
};

// Turn the API's overview into one list of machines, each with its containers.
function normalize(data, stats, busy, theme) {
  const guests = data.guests.map((g) => {
    const ts = g.ts || null;
    const tsHost = ts ? (ts.name || ts.ip) : null;
    const running = g.status === "running";
    const containers = g.docker.flatMap((b) => b.containers.map((c) => ({
      ...c, host: b.host, on: c.state === "running", vmRunning: running, lan: g.ip, tsHost,
      stats: stats[b.host]?.[c.id], busy: !!busy[`${b.host}/${c.id}`],
    })));
    return {
      ...g, key: `vm${g.vmid}`, kind: g.type === "lxc" ? "LXC" : "VM", running, containers, busy: !!busy[`vm/${g.vmid}`],
      dockerErrors: g.docker.map((b) => b.error).filter(Boolean),
      scrawl: theme !== "sh2" ? "" : !running ? "why is this one always off?" : containers.some((c) => c.game) ? "back up before you wipe anything!!" : "",
    };
  });
  for (const b of data.docker_unmapped) {  // Docker hosts from config.yaml that aren't a Proxmox guest
    guests.push({
      key: `dh-${b.host}`, vmid: null, name: b.host, kind: "Docker", type: "docker", running: !b.error, status: b.error ? "unreachable" : "running",
      tags: [], disks: [], usage: null, ip: null, ts: null, dockerTagged: true, dockerProblem: null, dockerErrors: b.error ? [b.error] : [], scrawl: "",
      containers: b.containers.map((c) => ({ ...c, host: b.host, on: c.state === "running", vmRunning: true, lan: null, tsHost: null,
        stats: stats[b.host]?.[c.id], busy: !!busy[`${b.host}/${c.id}`] })),
    });
  }
  return guests;
}

export default function App() {
  const [prefs, setPrefsState] = useState(() => loadPrefs(DEFAULT_PREFS));
  const setPrefs = (p) => setPrefsState((old) => { const n = { ...old, ...p }; savePrefs(n); return n; });
  const [data, setData] = useState(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [stats, setStats] = useState({});
  const [busy, setBusy] = useState({});
  const [toasts, setToasts] = useState([]);
  const [lines, setLines] = useState([{ k: "muted", t: "homelab console · type help or use a shortcut" }]);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(null);      // Deep Orbit: selected vessel key
  const [zoom, setZoom] = useState(null);    // Deep Orbit: vessel shown in the revolver
  const [pop, setPop] = useState(null);      // container popup: "host/id"
  const [hl, setHl] = useState(null);        // highlighted container row
  const [logsFor, setLogsFor] = useState(null);
  const timers = useRef([]);

  const theme = THEMES[prefs.theme] ? prefs.theme : "cyber";
  const T = THEMES[theme];
  const words = T.words;

  const toast = useCallback((text, err) => {
    const id = Math.random();
    setToasts((t) => [...t, { id, text, err }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  const handle = useCallback((e) => { if (e instanceof AuthError) setNeedsLogin(true); else toast(e.message, true); }, [toast]);

  const inflight = useRef(false);
  const refresh = useCallback(async () => {
    if (inflight.current) return;  // a slow Docker host must not stack up requests
    inflight.current = true;
    try {
      setData(await api("/overview"));
      setLoadError("");
      setNeedsLogin(false);
    } catch (e) {
      if (e instanceof AuthError) setNeedsLogin(true);
      else setLoadError(e.message);
    } finally {
      inflight.current = false;
    }
  }, []);

  useEffect(() => {
    if (needsLogin) return;
    refresh();
    const t = setInterval(() => !document.hidden && refresh(), 5000);
    return () => clearInterval(t);
  }, [needsLogin, refresh]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // container CPU/RAM, every 10s per Docker host
  const hostsKey = data ? [...data.guests.flatMap((g) => g.docker.map((b) => b.host)), ...data.docker_unmapped.map((b) => b.host)].join("|") : "";
  useEffect(() => {
    if (needsLogin || !hostsKey) return;
    const load = () => !document.hidden && hostsKey.split("|").forEach((h) =>
      api(`/docker/${enc(h)}/stats`).then((s) => setStats((p) => ({ ...p, [h]: s }))).catch(() => {}));
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [hostsKey, needsLogin]);

  const later = () => timers.current.push(setTimeout(refresh, 1500), setTimeout(refresh, 5000), setTimeout(refresh, 12000));
  const runBusy = async (key, fn, done) => {
    setBusy((b) => ({ ...b, [key]: true }));
    try { await fn(); toast(done); } catch (e) { handle(e); } finally {
      setBusy((b) => { const n = { ...b }; delete n[key]; return n; });
      later();
    }
  };

  const runTerminal = async (raw) => {
    const cmd = raw.trim();
    if (!cmd) return;
    if (cmd === "clear") { setLines([]); return; }
    setLines((l) => [...l, { k: "cmd", t: `$ ${cmd}` }]);
    try {
      const { lines: out } = await api("/terminal", { method: "POST", body: { cmd } });
      setLines((l) => [...l, ...out].slice(-300));
    } catch (e) {
      if (e instanceof AuthError) setNeedsLogin(true);
      else setLines((l) => [...l, { k: "err", t: e.message }]);
    }
  };

  const ctx = {
    prefs, words,
    power: (g, action) => {
      if (CONFIRM[action] && !window.confirm(CONFIRM[action](g.name))) return;
      runBusy(`vm/${g.vmid}`, () => api(`/proxmox/${enc(g.node)}/${g.type}/${g.vmid}/power/${action}`, { method: "POST" }), `${action} sent to ${g.name}`);
    },
    ctAction: (c, action) => {
      if (CT_CONFIRM[action] && !window.confirm(CT_CONFIRM[action](c.name))) return;
      runBusy(`${c.host}/${c.id}`, () => api(`/docker/${enc(c.host)}/containers/${enc(c.id)}/${action}`, { method: "POST" }),
        `${c.name}: ${{ start: "started", stop: "stopped", restart: "restarted", "save-stop": "saved & stopped", "force-stop": "force stopped" }[action]}`);
    },
    joinInfo: (c) => api(`/docker/${enc(c.host)}/containers/${enc(c.id)}/join`),
    logs: (c) => setLogsFor(c),
  };

  const guests = useMemo(() => (data ? normalize(data, stats, busy, theme) : []), [data, stats, busy, theme]);
  const q = query.trim().toLowerCase();
  const match = (s) => (s || "").toLowerCase().includes(q);
  const shownGuests = !q ? guests : guests
    .map((g) => (match(g.name) ? g : { ...g, containers: g.containers.filter((c) => match(c.name) || match(c.image)) }))
    .filter((g) => match(g.name) || g.containers.length);
  const allCts = shownGuests.flatMap((g) => g.containers);
  const counts = {
    vmOn: guests.filter((g) => g.running && g.vmid != null).length, vmAll: guests.filter((g) => g.vmid != null).length,
    ctOn: guests.flatMap((g) => g.containers).filter((c) => c.on).length, ctAll: guests.flatMap((g) => g.containers).length,
    tsOn: data?.tailscale ? guests.filter((g) => g.ts).length : null,
  };
  const findCt = (key) => guests.flatMap((g) => g.containers).find((c) => `${c.host}/${c.id}` === key);
  const popCt = pop ? findCt(pop) : null;
  const zoomG = zoom ? guests.find((g) => g.key === zoom) : null;
  const selG = guests.find((g) => g.key === sel) || shownGuests[0];

  const scrollTo = (id) => setTimeout(() => {
    const el = document.getElementById(id);
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
  }, 80);

  if (needsLogin) return <div className="root" data-theme={theme} style={themeVars(theme, prefs.accent)}><Login onDone={() => setNeedsLogin(false)} /></div>;

  const layout = theme;
  const host = data?.nodes?.[0];
  const cards = (list, showCts) => list.map((g) => <GuestCard key={g.key} g={g} ctx={ctx} showContainers={showCts} hl={hl} />);
  const machines = (list, showCts) => (
    <section id="sec-vm" aria-label={words.machinesTitle} className="a-guests" style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
      <div className="row-head"><h2 className="ttl page">{words.machinesTitle}</h2><span className="small" style={{ color: "var(--pageMuted)" }}>{words.machinesHint}</span></div>
      <div className="guest-grid">{cards(list, showCts)}</div>
      {!list.length && data && <span style={{ color: "var(--pageMuted)" }}>{q ? "Nothing matches your search." : "No machines found."}</span>}
    </section>
  );
  const storage = prefs.storage && data && <StoragePanel pools={data.pools} words={words} />;
  const term = prefs.terminal && <Terminal words={words} lines={lines} run={runTerminal} />;
  const log = data && <ActivityPanel items={data.activity} words={words} />;
  const hostPanel = (data?.nodes || []).map((n) => <HostPanel key={n.node} node={n} words={words} showGraph={prefs.graphs} />);

  return (
    <div className={`root${prefs.compact ? " compact" : ""}`} data-theme={theme} style={themeVars(theme, prefs.accent)}>
      {prefs.grime && <Grime T={T} />}
      <div className="wrap">
        <Header theme={theme} counts={counts} query={query} setQuery={setQuery} open={prefs.customize} toggle={() => setPrefs({ customize: !prefs.customize })} />
        {prefs.customize && <Customize prefs={{ ...prefs, theme }} setPrefs={setPrefs} onLogout={() => { clearToken(); setNeedsLogin(true); setData(null); }} />}
        {loadError && <div className="banner">Can't load the dashboard: {loadError}</div>}
        {data?.errors?.proxmox && <div className="banner">{data.errors.proxmox}</div>}
        {data?.errors?.tailscale && <div className="banner">{data.errors.tailscale}</div>}
        {!data && !loadError && <div style={{ padding: 40, textAlign: "center", color: "var(--pageMuted)" }}>Loading…</div>}

        {data && layout === "cyber" && (
          <div className="lay cyber">
            <CyberNav counts={counts} cpu={Math.round((host?.cpu || 0) * 100)} />
            <div className="stack">{hostPanel}{storage}</div>
            <ContainerTable containers={allCts} ctx={ctx} />
            {machines(shownGuests, false)}
            <div className="stack">{term}{log}</div>
          </div>
        )}

        {data && layout === "space" && (
          <div className="lay space">
            <div className="stack a-side">{hostPanel}{storage}</div>
            <OrbitMap guests={shownGuests} words={words} selectedId={selG?.key} popId={pop?.replace("/", "")}
              onVessel={(g) => { setSel(g.key); setZoom(g.key); }} onMoon={(c) => { const g = guests.find((x) => x.containers.some((y) => y.host === c.host && y.id === c.id)); if (g) setSel(g.key); setPop(`${c.host}/${c.id}`); }} />
            {machines(selG ? [selG] : [], true)}
            <div className="stack a-comms">{term}{log}</div>
          </div>
        )}

        {data && layout === "sh2" && (
          <div className="lay sh2">
            <div className="stack a-side"><PaperMap guests={shownGuests} words={words} />{hostPanel}{storage}</div>
            {machines(shownGuests, true)}
            <div className="stack a-comms">{term}{log}</div>
          </div>
        )}
      </div>

      {zoomG && <Revolver g={zoomG} ctx={ctx} onClose={() => setZoom(null)}
        onOpen={(c) => { setZoom(null); setPop(`${c.host}/${c.id}`); }}
        onShowVessel={() => { setZoom(null); scrollTo("sec-vm"); }} />}
      {popCt && <ContainerPopup c={popCt} ctx={ctx} onClose={() => setPop(null)}
        onShow={() => {
          const key = `${popCt.host}/${popCt.id}`;
          setPop(null); setHl(key); scrollTo(`ct-${popCt.host}-${popCt.id}`);
          timers.current.push(setTimeout(() => setHl((h) => (h === key ? null : h)), 4000));
        }} />}
      {logsFor && <LogsDialog c={logsFor} onClose={() => setLogsFor(null)} onError={handle} />}

      <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast${t.err ? " err" : ""}`}>{t.text}</div>)}</div>
    </div>
  );
}

function LogsDialog({ c, onClose, onError }) {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const pre = useRef(null);
  const load = useCallback(() => {
    setLoading(true);
    api(`/docker/${enc(c.host)}/containers/${enc(c.id)}/logs?tail=300`)
      .then((d) => setText(d.logs)).catch(onError).finally(() => setLoading(false));
  }, [c.host, c.id, onError]);
  useEffect(load, [load]);
  useEffect(() => { if (pre.current) pre.current.scrollTop = pre.current.scrollHeight; }, [text]);
  return (
    <Dialog label={`${c.name} logs`} onClose={onClose} wide>
      <DialogHead title={`${c.name} · logs`} sub={`on ${c.host} · last 300 lines`} onClose={onClose} />
      <pre ref={pre} className="logs-pre">{text || (loading ? "Loading…" : "No output.")}</pre>
      <div className="actions"><button className="btn" disabled={loading} onClick={load}>Refresh</button></div>
    </Dialog>
  );
}
