"""Small async client for the Proxmox VE REST API (works on Proxmox VE 8 and 9)."""
import re

import httpx

from .config import Settings

GUEST_FIELDS = ("vmid", "name", "node", "type", "status", "cpu", "maxcpu",
                "mem", "maxmem", "disk", "maxdisk", "uptime", "netin", "netout", "tags")
NODE_FIELDS = ("node", "status", "cpu", "maxcpu", "mem", "maxmem", "disk", "maxdisk", "uptime")
DISK_KEY = re.compile(r"^(scsi|virtio|sata|ide|efidisk|tpmstate)\d+$|^rootfs$|^mp\d+$")
SIZE = re.compile(r"size=(\d+(?:\.\d+)?)([KMGT]?)")
UNIT = {"": 1, "K": 1024, "M": 1024 ** 2, "G": 1024 ** 3, "T": 1024 ** 4}


def parse_disks(config: dict) -> list[dict]:
    """Turn 'scsi0: local-lvm:vm-101-disk-0,size=32G' lines into {dev, pool, size}."""
    out = []
    for key, value in (config or {}).items():
        if not DISK_KEY.match(key) or not isinstance(value, str):
            continue
        if "media=cdrom" in value or key.startswith(("efidisk", "tpmstate")):
            continue
        pool = value.split(":", 1)[0] if ":" in value else ""
        m = SIZE.search(value)
        size = int(float(m.group(1)) * UNIT[m.group(2)]) if m else None
        if pool and pool != "none":
            out.append({"dev": key, "pool": pool, "size": size})
    out.sort(key=lambda d: (d["dev"] != "rootfs", d["dev"]))
    return out


def parse_tags(raw) -> list[str]:
    return [t for t in re.split(r"[;, ]+", raw or "") if t]


class ProxmoxClient:
    def __init__(self, s: Settings):
        self._client = httpx.AsyncClient(
            base_url=f"{s.proxmox_url}/api2/json",
            headers={"Authorization": f"PVEAPIToken={s.proxmox_token_id}={s.proxmox_token_secret}"},
            verify=s.proxmox_verify_ssl,
            timeout=10,
        )

    async def close(self):
        await self._client.aclose()

    async def _request(self, method: str, path: str, **params):
        r = await self._client.request(method, path, params=params or None)
        r.raise_for_status()
        return r.json().get("data")

    async def resources(self):
        """One call that returns every node, VM, LXC and storage in the cluster."""
        data = await self._request("GET", "/cluster/resources")
        nodes, guests, storage = [], [], []
        for item in data:
            kind = item.get("type")
            if kind == "node":
                nodes.append({k: item.get(k) for k in NODE_FIELDS})
            elif kind in ("qemu", "lxc") and not item.get("template"):
                g = {k: item.get(k) for k in GUEST_FIELDS}
                g["tags"] = parse_tags(g.get("tags"))
                guests.append(g)
            elif kind == "storage":
                storage.append({"name": item.get("storage"), "node": item.get("node"), "used": item.get("disk"),
                                "total": item.get("maxdisk"), "plugin": item.get("plugintype"),
                                "content": item.get("content"), "status": item.get("status"),
                                "shared": bool(item.get("shared"))})
        nodes.sort(key=lambda n: n["node"] or "")
        guests.sort(key=lambda g: g["vmid"] or 0)
        return nodes, guests, storage

    async def guest_config(self, node: str, kind: str, vmid: int) -> dict:
        return await self._request("GET", f"/nodes/{node}/{kind}/{vmid}/config") or {}

    async def physical_disks(self, node: str) -> list[dict]:
        """The node's physical disks with their type (ssd, hdd, nvme)."""
        return await self._request("GET", f"/nodes/{node}/disks/list") or []

    async def power(self, node: str, kind: str, vmid: int, action: str) -> str:
        """Returns the Proxmox task id (UPID)."""
        return await self._request("POST", f"/nodes/{node}/{kind}/{vmid}/status/{action}")

    async def guest_ipv4s(self, node: str, kind: str, vmid: int) -> list[tuple[str, str]]:
        """(interface name, IPv4) pairs. VMs need the QEMU guest agent, LXCs work out of the box."""
        out = []
        if kind == "qemu":
            data = await self._request("GET", f"/nodes/{node}/qemu/{vmid}/agent/network-get-interfaces")
            for iface in (data or {}).get("result", []):
                for a in iface.get("ip-addresses") or []:
                    if a.get("ip-address-type") == "ipv4":
                        out.append((iface.get("name", ""), a.get("ip-address", "")))
        else:
            data = await self._request("GET", f"/nodes/{node}/lxc/{vmid}/interfaces")
            for iface in data or []:
                inet = iface.get("inet")
                for addr in (inet if isinstance(inet, list) else [inet] if inet else []):
                    out.append((iface.get("name", ""), addr.split("/")[0]))
        return out

    async def guest_fs_used(self, node: str, vmid: int) -> tuple[int, int] | None:
        """(used, total) bytes of a VM's filesystems via the guest agent, or None."""
        data = await self._request("GET", f"/nodes/{node}/qemu/{vmid}/agent/get-fsinfo")
        used = total = 0
        seen = set()
        for fs in (data or {}).get("result", []):
            if fs.get("type") in ("tmpfs", "devtmpfs", "squashfs", "overlay") or "total-bytes" not in fs:
                continue
            key = tuple(sorted(d.get("serial") or d.get("dev") or "" for d in fs.get("disk") or [])) or fs.get("mountpoint")
            if key in seen:
                continue
            seen.add(key)
            used += fs.get("used-bytes") or 0
            total += fs.get("total-bytes") or 0
        return (used, total) if total else None

    async def node_rrd(self, node: str, timeframe: str):
        return await self._request("GET", f"/nodes/{node}/rrddata", timeframe=timeframe, cf="AVERAGE")

    async def guest_rrd(self, node: str, kind: str, vmid: int, timeframe: str):
        return await self._request("GET", f"/nodes/{node}/{kind}/{vmid}/rrddata", timeframe=timeframe, cf="AVERAGE")
