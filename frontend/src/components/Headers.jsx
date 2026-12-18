const SlidersIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true">
    <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><path d="M14 4v4M8 10v4M16 16v4" />
  </svg>
);

export default function Header({ theme, counts, query, setQuery, open, toggle }) {
  const { vmOn, vmAll, ctOn, ctAll, tsOn } = counts;
  const custStyle = open ? { background: "var(--accent)", color: "var(--primaryFg)" } : { background: "transparent", color: "var(--accent)" };
  const search = (ph) => (
    <label><span className="sr">Search</span>
      <input type="search" placeholder={ph} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
  );

  if (theme === "cyber") return (
    <header className="hdr-cyber">
      <div className="plate"><h1>HOMELAB</h1><span>// ROT · NODE PVE</span></div>
      <div className="hdr-read">
        <div><small>MACHINES</small><b><em style={{ color: "var(--accent)", fontStyle: "normal" }}>{vmOn}</em><span>/{vmAll}</span></b></div>
        <div><small>CONTAINERS</small><b><em style={{ color: "var(--accent)", fontStyle: "normal" }}>{ctOn}</em><span>/{ctAll}</span></b></div>
        <div><small>TAILNET</small><b><em style={{ color: "var(--accent2)", fontStyle: "normal" }}>{tsOn ?? "–"}</em><span>/{vmAll}</span></b></div>
      </div>
      <div className="tools">
        {search("search_")}
        <button className="cust" style={custStyle} onClick={toggle} aria-expanded={open} aria-label="Customize" title="Customize"><SlidersIcon /></button>
      </div>
    </header>
  );

  if (theme === "space") return (
    <header className="hdr-space">
      <div className="title"><h1>Flight deck</h1><span className="small muted">Node pve · {new Date().toLocaleDateString()}</span></div>
      <div className="boxes">
        <div className="box"><small>Vessels lit</small><b>{vmOn}<span>/{vmAll}</span></b></div>
        <div className="box"><small>Moons on</small><b>{ctOn}<span>/{ctAll}</span></b></div>
        <div className="box"><small>Tailnet link</small><b>{tsOn ?? "–"}<span>/{vmAll}</span></b></div>
      </div>
      <div className="tools">
        {search("> find")}
        <button className="cust" style={custStyle} onClick={toggle} aria-expanded={open}>Config</button>
      </div>
    </header>
  );

  return (
    <header className="hdr-sh2">
      <div className="note"><span className="tape" aria-hidden="true" /><h1>homelab</h1><span>property of mees. do not touch.</span></div>
      <p>
        {vmOn} of {vmAll} machines <u>still alive</u>. {ctOn} of {ctAll} containers answering.
        {tsOn != null ? ` ${tsOn} can be reached from outside the fog.` : ""}
      </p>
      <div className="tools">
        {search("search...")}
        <button className="cust" onClick={toggle} aria-expanded={open}>settings</button>
      </div>
    </header>
  );
}
