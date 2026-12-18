"""Optional: reads your tailnet's devices from the Tailscale API to show TS names and IPs.

Needs `tailscale.tailnet` in config.yaml and a read-only API access token in TAILSCALE_API_KEY.
"""
import time

import httpx


class Tailscale:
    def __init__(self, tailnet: str, api_key: str):
        self.enabled = bool(tailnet and api_key)
        self.tailnet = tailnet
        self._key = api_key
        self._cache: tuple[float, dict] = (0.0, {})
        self.error: str | None = None

    async def devices(self) -> dict[str, dict]:
        """hostname (lower case) -> {name, ip, online}. Cached for a minute."""
        if not self.enabled:
            return {}
        stamp, data = self._cache
        if time.monotonic() - stamp < 60:
            return data
        try:
            async with httpx.AsyncClient(timeout=8) as client:
                r = await client.get(f"https://api.tailscale.com/api/v2/tailnet/{self.tailnet}/devices",
                                     headers={"Authorization": f"Bearer {self._key}"})
                r.raise_for_status()
            out = {}
            for d in r.json().get("devices", []):
                host = (d.get("hostname") or "").lower()
                ips = [a for a in d.get("addresses") or [] if a.count(".") == 3]
                if host:
                    out[host] = {"name": d.get("name", "").rstrip("."), "ip": ips[0] if ips else None,
                                 "online": d.get("connectedToControl")}
            self._cache, self.error = (time.monotonic(), out), None
            return out
        except Exception as e:  # never let Tailscale break the dashboard
            self.error = f"Tailscale API: {e}"
            self._cache = (time.monotonic() - 45, data)  # try again in ~15s
            return data
