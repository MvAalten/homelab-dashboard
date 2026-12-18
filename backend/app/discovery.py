"""Finds Docker VMs by themselves: every running guest with the discovery tag (default "docker").

VMs report their IP through the QEMU guest agent; LXCs report it directly.
"""
import asyncio
import ipaddress
import re
import time

import httpx

from .config import DockerHost, Settings
from .proxmox import ProxmoxClient

SKIP_IFACES = ("lo", "docker", "br-", "veth", "virbr", "tailscale", "cni", "flannel", "cali", "wg", "zt")


def pick_ipv4(candidates: list[tuple[str, str]]) -> str | None:
    for iface, ip in candidates:
        if iface.startswith(SKIP_IFACES):
            continue
        try:
            addr = ipaddress.ip_address(ip)
        except ValueError:
            continue
        if addr.version == 4 and not addr.is_link_local and not ip.startswith("127.0.0.1"):
            return ip
    return None


STATIC_IP = re.compile(r"(?:^|,)ip=(\d+\.\d+\.\d+\.\d+)")


def ip_from_config(config: dict) -> str | None:
    """A static IP set in Proxmox itself: cloud-init ipconfigN on VMs, netN on LXCs. Works without the guest agent."""
    for key in sorted(config or {}):
        if re.match(r"^(ipconfig|net)\d+$", key):
            m = STATIC_IP.search(str(config[key]))
            if m:
                return m.group(1)
    return None


def _problem(e: Exception, kind: str) -> str:
    if isinstance(e, httpx.HTTPStatusError):
        code = e.response.status_code
        text = e.response.text.lower()
        if code in (401, 403):
            return "Proxmox refused the IP lookup. Add VM.GuestAgent.Audit (PVE 9) or VM.Monitor (PVE 8) to the role."
        if "agent" in text and ("not running" in text or "no qemu guest agent" in text):
            return "No IP found. Install qemu-guest-agent, or set a static IP in its Cloud-Init tab."
        return f"IP lookup failed ({code})."
    if kind == "qemu":
        return "No IP found. Install qemu-guest-agent, or set a static IP in its Cloud-Init tab."
    return f"IP lookup failed: {e}"


class Discovery:
    def __init__(self, s: Settings, proxmox: ProxmoxClient):
        self.tag = s.discovery_tag
        self.port = s.discovery_port
        self.static_names = {h.name for h in s.docker_hosts}
        self.px = proxmox
        self.hosts: dict[int, DockerHost] = {}
        self.problems: dict[int, str] = {}
        self.ips: dict[int, str] = {}
        self._last = 0.0
        self._signature = None
        self._lock = asyncio.Lock()

    async def refresh(self, guests: list[dict]):
        signature = tuple(sorted((g["vmid"], g["status"], self.tag in (g.get("tags") or [])) for g in guests))
        interval = 15 if self.problems else 60
        if signature == self._signature and time.monotonic() - self._last < interval:
            return
        async with self._lock:
            running = [g for g in guests if g["status"] == "running"]

            async def lookup(g):
                try:
                    found = await self.px.guest_ipv4s(g["node"], g["type"], g["vmid"])
                    if pick_ipv4(found):
                        return g, found
                    err = None
                except Exception as e:  # no guest agent: fall back to a static IP from the VM's config
                    found, err = [], e
                try:
                    ip = ip_from_config(await self.px.guest_config(g["node"], g["type"], g["vmid"]))
                except Exception:
                    ip = None
                if ip:
                    return g, [("config", ip)]
                if err:
                    raise err
                return g, found

            results = await asyncio.gather(*(lookup(g) for g in running), return_exceptions=True)
            hosts, problems, ips, used = {}, {}, {}, set(self.static_names)
            for g, res in zip(running, results):
                tagged = bool(self.tag) and self.tag in (g.get("tags") or [])
                if isinstance(res, Exception):
                    if tagged:
                        problems[g["vmid"]] = _problem(res, g["type"])
                    continue
                ip = pick_ipv4(res[1])
                if ip:
                    ips[g["vmid"]] = ip
                if not tagged:
                    continue
                if not ip:
                    problems[g["vmid"]] = ("No IP found. Install qemu-guest-agent, or set a static IP in its Cloud-Init tab."
                                           if g["type"] == "qemu" else "This LXC reports no IPv4 address.")
                    continue
                name = g.get("name") or f"vm-{g['vmid']}"
                if name in used:
                    name = f"{name}-{g['vmid']}"
                used.add(name)
                hosts[g["vmid"]] = DockerHost(name=name, url=f"tcp://{ip}:{self.port}", vmid=g["vmid"])
            self.hosts, self.problems, self.ips = hosts, problems, ips
            self._signature, self._last = signature, time.monotonic()

    def all_hosts(self, static: list[DockerHost]) -> list[DockerHost]:
        static_vmids = {h.vmid for h in static if h.vmid}
        return list(static) + [h for vmid, h in self.hosts.items() if vmid not in static_vmids]
