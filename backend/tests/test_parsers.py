"""Run with: cd backend && python -m pytest -q"""
import asyncio

from app.discovery import ip_from_config, pick_ipv4
from app.proxmox import parse_disks, parse_tags
from app import terminal


def test_disks_skip_cdrom_and_efi():
    cfg = {"scsi0": "local-lvm:vm-300-disk-0,discard=on,size=120G", "ide2": "local-lvm:vm-300-cloudinit,media=cdrom",
           "efidisk0": "local-lvm:vm-300-disk-1,size=4M", "net0": "virtio=AA,bridge=vmbr0"}
    assert parse_disks(cfg) == [{"dev": "scsi0", "pool": "local-lvm", "size": 120 * 1024 ** 3}]


def test_lxc_rootfs_and_mountpoint():
    cfg = {"rootfs": "local-lvm:vm-101-disk-0,size=8G", "mp0": "hdd:101/vm-101-disk-1.raw,mp=/media,size=500G"}
    assert [d["dev"] for d in parse_disks(cfg)] == ["rootfs", "mp0"]
    assert parse_disks(cfg)[1]["pool"] == "hdd"


def test_tags():
    assert parse_tags("docker;games") == ["docker", "games"]
    assert parse_tags(None) == []


def test_static_ip_fallback():
    assert ip_from_config({"ipconfig0": "ip=192.168.2.201/24,gw=192.168.2.254"}) == "192.168.2.201"
    assert ip_from_config({"net0": "name=eth0,bridge=vmbr0,ip=192.168.2.60/24,type=veth"}) == "192.168.2.60"
    assert ip_from_config({"net0": "name=eth0,bridge=vmbr0,ip=dhcp"}) is None


def test_pick_ipv4_skips_docker_and_tailscale():
    found = [("lo", "127.0.0.1"), ("docker0", "172.17.0.1"), ("tailscale0", "100.64.0.1"), ("eth0", "192.168.2.201")]
    assert pick_ipv4(found) == "192.168.2.201"


def test_terminal_refuses_unknown_commands():
    async def overview():
        raise AssertionError("must not be called")
    lines = asyncio.run(terminal.run("rm -rf /", overview, hub=None))
    assert lines[0]["k"] == "err"


def test_genpass_length_is_clamped():
    async def overview():
        return {}
    lines = asyncio.run(terminal.run("genpass 4", overview, hub=None))
    assert len(lines[0]["t"]) == 8
