import { useState } from "react";
import { api, setToken } from "../api.js";

export default function Login({ onDone }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { token } = await api("/login", { method: "POST", body: { password } });
      setToken(token);
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login-wrap">
      <form className="pnl login" onSubmit={submit}>
        <h1 className="ttl">Homelab</h1>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }} className="small">Dashboard password
          <input type="password" value={password} autoFocus onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <div className="problem" role="alert">{error}</div>}
        <button className="btn primary" disabled={busy || !password}>{busy ? "…" : "Log in"}</button>
      </form>
    </div>
  );
}
