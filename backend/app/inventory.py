"""Slow-changing facts, cached: each guest's disks, which pools are SSD or HDD, and VM disk usage."""
import asyncio
import time

from .config import Settings
from .proxmox import ProxmoxClient, parse_disks


class Inventory:
    def __init__(self, s: Settings, px: ProxmoxClient):
        self.px = px
        self.overrides = s.storage_types
        self._disks: dict[int, tuple[float, list]] = {}
        self._fs: dict[int, tuple[float, tuple | None]] = {}
        self._node_types: dict[str, tuple[float, str | None]] = {}

    async def guest_disks(self, guests: list[dict]) -> dict[int, list]:
        async def one(g):
            cached = self._disks.get(g["vmid"])
            if cached and time.monotonic() - cached[0] < 300:
                return g["vmid"], cached[1]
            try:
                disks = parse_disks(await self.px.guest_config(g["node"], g["type"], g["vmid"]))
            except Exception:
                disks = cached[1] if cached else []
            self._disks[g["vmid"]] = (time.monotonic(), disks)
            return g["vmid"], disks
        return dict(await asyncio.gather(*(one(g) for g in guests)))

    async def vm_usage(self, guests: list[dict]) -> dict[int, tuple | None]:
        """(used, total) for running VMs via the guest agent. LXCs report it themselves."""
        async def one(g):
            cached = self._fs.get(g["vmid"])
            if cached and time.monotonic() - cached[0] < 120:
                return g["vmid"], cached[1]
            try:
                val = await self.px.guest_fs_used(g["node"], g["vmid"])
            except Exception:
                val = None
            self._fs[g["vmid"]] = (time.monotonic(), val)
            return g["vmid"], val
        vms = [g for g in guests if g["type"] == "qemu" and g["status"] == "running"]
        return dict(await asyncio.gather(*(one(g) for g in vms)))

    async def node_type(self, node: str) -> str | None:
        """SSD or HDD if every physical disk in the node is that kind, else None (mixed or unknown)."""
        cached = self._node_types.get(node)
        if cached and time.monotonic() - cached[0] < 3600:
            return cached[1]
        try:
            kinds = {str(d.get("type", "")).lower() for d in await self.px.physical_disks(node)}
            # Proxmox often reports old spinning disks as "unknown": then we can't tell, so say nothing.
            kinds = {"ssd" if k in ("ssd", "nvme") else k for k in kinds}
            value = "SSD" if kinds == {"ssd"} else "HDD" if kinds == {"hdd"} else None
        except Exception:
            value = None
        self._node_types[node] = (time.monotonic(), value)
        return value

    async def pool_type(self, pool: str, node: str) -> str | None:
        """config storage_types first, then the pool's name (hdd, ssd, nvme), then the node's disks."""
        if pool in self.overrides:
            return self.overrides[pool]
        low = pool.lower()
        if "hdd" in low or "spin" in low:
            return "HDD"
        if "ssd" in low or "nvme" in low:
            return "SSD"
        return await self.node_type(node)
