"""Settings: config.yaml for non-secret things, environment variables for secrets."""
import os
from dataclasses import dataclass, field
from pathlib import Path

import yaml


@dataclass
class DockerHost:
    name: str
    url: str
    vmid: int | None = None


@dataclass
class Settings:
    proxmox_url: str
    proxmox_token_id: str
    proxmox_token_secret: str
    proxmox_verify_ssl: bool
    docker_hosts: list[DockerHost] = field(default_factory=list)  # hosts listed by hand
    discovery_tag: str = "docker"  # "" turns auto-discovery off
    discovery_port: int = 2375
    hidden_containers: set[str] = field(default_factory=set)
    storage_types: dict[str, str] = field(default_factory=dict)  # pool name -> "SSD" / "HDD"
    tailscale_tailnet: str = ""
    tailscale_api_key: str = ""
    dashboard_password: str = ""


def load_settings() -> Settings:
    path = Path(os.environ.get("CONFIG_PATH", "/config/config.yaml"))
    if not path.exists():
        raise RuntimeError(f"Config file not found: {path}. Copy config.example.yaml to config.yaml.")
    data = yaml.safe_load(path.read_text()) or {}

    px = data.get("proxmox") or {}
    url = str(px.get("url", "")).rstrip("/")
    token_id = str(px.get("token_id", ""))
    secret = os.environ.get("PROXMOX_TOKEN_SECRET", "")
    if not (url and token_id and secret):
        raise RuntimeError("proxmox.url, proxmox.token_id and env PROXMOX_TOKEN_SECRET are required.")

    hosts = []
    for h in data.get("docker_hosts") or []:
        if not h.get("name") or not h.get("url"):
            raise RuntimeError(f"Every docker_hosts entry needs a name and url: {h}")
        vmid = h.get("vmid")
        hosts.append(DockerHost(name=str(h["name"]), url=str(h["url"]), vmid=int(vmid) if vmid else None))
    if len({h.name for h in hosts}) != len(hosts):
        raise RuntimeError("docker_hosts names must be unique.")

    disc = data.get("docker_discovery") or {}
    types = {}
    for pool, kind in (data.get("storage_types") or {}).items():
        kind = str(kind).upper()
        if kind not in ("SSD", "HDD", "NVME"):
            raise RuntimeError(f"storage_types.{pool} must be SSD, NVME or HDD")
        types[str(pool)] = "SSD" if kind == "NVME" else kind
    ts = data.get("tailscale") or {}

    return Settings(
        proxmox_url=url,
        proxmox_token_id=token_id,
        proxmox_token_secret=secret,
        proxmox_verify_ssl=bool(px.get("verify_ssl", False)),
        docker_hosts=hosts,
        discovery_tag=str(disc.get("tag", "docker") or ""),
        discovery_port=int(disc.get("port", 2375)),
        hidden_containers=set(data.get("hidden_containers") or ["docker-socket-proxy"]),
        storage_types=types,
        tailscale_tailnet=str(ts.get("tailnet", "") or ""),
        tailscale_api_key=os.environ.get("TAILSCALE_API_KEY", ""),
        dashboard_password=os.environ.get("DASHBOARD_PASSWORD", ""),
    )
