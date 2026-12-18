"""Homelab dashboard API: Proxmox (VMs/LXCs/storage) + Docker (containers per VM) + optional Tailscale."""
import asyncio
import hashlib
import hmac
import time
from contextlib import asynccontextmanager
from typing import Literal

import httpx
import requests
from docker.errors import DockerException, NotFound
from fastapi import Depends, FastAPI, Header, HTTPException, Path, Query
from pydantic import BaseModel, Field

from . import terminal
from .activity import Activity
from .config import load_settings
from .discovery import Discovery
from .docker_hosts import DockerHub, HiddenContainer, NotAGameServer, UnknownHost
from .inventory import Inventory
from .proxmox import ProxmoxClient
from .tailscale import Tailscale

settings = load_settings()
proxmox = ProxmoxClient(settings)
hub = DockerHub(settings.docker_hosts, settings.hidden_containers)
discovery = Discovery(settings, proxmox)
inventory = Inventory(settings, proxmox)
tailscale = Tailscale(settings.tailscale_tailnet, settings.tailscale_api_key)
activity = Activity()
_size_jobs: set[str] = set()


@asynccontextmanager
async def lifespan(_app):
    yield
    await proxmox.close()


app = FastAPI(title="Homelab Dashboard", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

Kind = Literal["qemu", "lxc"]
PowerAction = Literal["start", "shutdown", "stop", "reboot"]
ContainerAction = Literal["start", "stop", "restart", "save-stop", "force-stop"]
Timeframe = Literal["hour", "day", "week"]
Node = Path(pattern=r"^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$")
_failed_logins: list[float] = []


# ---------- auth ----------

def _session_token() -> str:
    # Derived from the password, so the password itself never sits in the browser.
    return hmac.new(settings.dashboard_password.encode(), b"homelab-dashboard-session", hashlib.sha256).hexdigest()


def require_auth(authorization: str = Header(default="")):
    if not settings.dashboard_password:
        return
    token = authorization.removeprefix("Bearer ").strip()
    if not hmac.compare_digest(token.encode(), _session_token().encode()):
        raise HTTPException(401, "Not logged in")


class LoginBody(BaseModel):
    password: str


@app.post("/api/login")
async def login(body: LoginBody):
    if not settings.dashboard_password:
        return {"token": "", "auth": False}
    now = time.monotonic()
    _failed_logins[:] = [t for t in _failed_logins if now - t < 300]
    if len(_failed_logins) >= 10:  # 10 wrong tries in 5 minutes locks the login for a while
        raise HTTPException(429, "Too many wrong passwords. Try again in a few minutes.")
    if not hmac.compare_digest(body.password.encode(), settings.dashboard_password.encode()):
        _failed_logins.append(now)
        await asyncio.sleep(1)
        raise HTTPException(401, "Wrong password")
    return {"token": _session_token(), "auth": True}


@app.get("/api/health")
async def health():
    return {"ok": True}


# ---------- helpers ----------

def _proxmox_error(e: Exception) -> HTTPException:
    if isinstance(e, httpx.HTTPStatusError):
        code = e.response.status_code
        if code in (401, 403):
            return HTTPException(502, f"Proxmox refused the request ({code}). Check the API token and its permissions.")
        return HTTPException(502, f"Proxmox error {code}: {e.response.text[:200]}")
    return HTTPException(502, f"Can't reach Proxmox: {e}")


def _docker_msg(name: str, e: Exception) -> str:
    text = str(e)
    if "Connection refused" in text or "timed out" in text.lower() or "Max retries" in text:
        return f"Can't reach Docker on {name}. Is the VM on and docker-socket-proxy running?"
    if "403" in text:
        return f"docker-socket-proxy on {name} blocked this call. Check its settings."
    return f"Docker error on {name}: {text[:200]}"


async def _docker(fn, host, *args):
    try:
        return await asyncio.to_thread(fn, host, *args)
    except UnknownHost:
        raise HTTPException(404, "Unknown Docker host")
    except HiddenContainer:
        raise HTTPException(403, "This container is hidden from the dashboard")
    except NotAGameServer:
        raise HTTPException(400, "That container isn't marked as a game server (label homelab.game=true)")
    except NotFound:
        raise HTTPException(404, "Container not found")
    except (DockerException, requests.RequestException) as e:
        raise HTTPException(502, _docker_msg(host, e))


async def _docker_block(name: str) -> dict:
    if name not in _size_jobs:  # container disk sizes are slow to get, so they load in the background
        _size_jobs.add(name)

        async def job():
            try:
                await asyncio.to_thread(hub.refresh_sizes, name)
            finally:
                _size_jobs.discard(name)
        asyncio.create_task(job())
    try:
        containers = await asyncio.to_thread(hub.list_containers, name)
        return {"host": name, "containers": containers, "error": None}
    except (DockerException, requests.RequestException) as e:
        return {"host": name, "containers": [], "error": _docker_msg(name, e)}


# ---------- overview ----------

async def build_overview() -> dict:
    errors = {}
    nodes, guests, storage = [], [], []
    try:
        nodes, guests, storage = await proxmox.resources()
    except Exception as e:
        errors["proxmox"] = _proxmox_error(e).detail

    if "proxmox" not in errors:  # with Proxmox down, keep the Docker hosts we already know
        await discovery.refresh(guests)
    hub.set_hosts(discovery.all_hosts(hub.static))
    hosts = list(hub.hosts.values())

    blocks, disks, usage, ts_devices = await asyncio.gather(
        asyncio.gather(*(_docker_block(h.name) for h in hosts)),
        inventory.guest_disks(guests),
        inventory.vm_usage(guests),
        tailscale.devices(),
    )
    if tailscale.error:
        errors["tailscale"] = tailscale.error

    by_vmid = {g["vmid"]: g for g in guests}
    unmapped = []
    for host, block in zip(hosts, blocks):
        g = by_vmid.get(host.vmid) if host.vmid else None
        if g is not None:
            g.setdefault("docker", []).append(block)
            g["ip"] = host.url.split("//", 1)[-1].rsplit(":", 1)[0]
        else:
            unmapped.append(block)

    # storage pools: one entry per pool (shared pools only once)
    pools, seen = [], set()
    for st in storage:
        if not st.get("total") and st["status"] in (None, "available"):
            continue
        key = st["name"] if st["shared"] else (st["name"], st["node"])
        if key in seen:
            continue
        seen.add(key)
        pools.append({**st, "type": await inventory.pool_type(st["name"], st["node"]), "by": [],
                      "offline": st["status"] not in (None, "available")})
    pool_type = {p["name"]: p["type"] for p in pools}

    for g in guests:
        g.setdefault("docker", [])
        g["ip"] = g.get("ip") or discovery.ips.get(g["vmid"])
        g["dockerProblem"] = discovery.problems.get(g["vmid"])
        g["dockerTagged"] = bool(discovery.tag and discovery.tag in g["tags"])
        g["disks"] = [{**d, "type": pool_type.get(d["pool"])} for d in disks.get(g["vmid"], [])]
        if g["type"] == "lxc" and g.get("maxdisk") and g["status"] == "running":
            g["usage"] = {"used": g.get("disk"), "total": g.get("maxdisk")}
        else:
            u = usage.get(g["vmid"])
            g["usage"] = {"used": u[0], "total": u[1]} if u else None
        dev = ts_devices.get((g.get("name") or "").lower())
        g["ts"] = dev
        for d in g["disks"]:
            for p in pools:
                if p["name"] == d["pool"] and g["name"] not in p["by"]:
                    p["by"].append(g["name"])

    return {"nodes": nodes, "guests": guests, "docker_unmapped": unmapped, "pools": pools,
            "errors": errors, "tailscale": tailscale.enabled, "activity": activity.list()}


@app.get("/api/overview", dependencies=[Depends(require_auth)])
async def overview():
    return await build_overview()


# ---------- proxmox ----------

@app.post("/api/proxmox/{node}/{kind}/{vmid}/power/{action}", dependencies=[Depends(require_auth)])
async def guest_power(kind: Kind, vmid: int, action: PowerAction, node: str = Node):
    try:
        upid = await proxmox.power(node, kind, vmid, action)
    except Exception as e:
        err = _proxmox_error(e)
        activity.add(f"{action} {kind} {vmid} failed: {err.detail}", ok=False)
        raise err
    activity.add(f"{action} sent to {kind} {vmid}")
    return {"ok": True, "task": upid}


@app.get("/api/proxmox/{node}/rrd", dependencies=[Depends(require_auth)])
async def node_rrd(node: str = Node, timeframe: Timeframe = "hour"):
    try:
        return await proxmox.node_rrd(node, timeframe)
    except Exception as e:
        raise _proxmox_error(e)


@app.get("/api/proxmox/{node}/{kind}/{vmid}/rrd", dependencies=[Depends(require_auth)])
async def guest_rrd(kind: Kind, vmid: int, node: str = Node, timeframe: Timeframe = "hour"):
    try:
        return await proxmox.guest_rrd(node, kind, vmid, timeframe)
    except Exception as e:
        raise _proxmox_error(e)


# ---------- docker ----------

@app.get("/api/docker/{host}/stats", dependencies=[Depends(require_auth)])
async def docker_stats(host: str):
    return await _docker(hub.stats, host)


@app.post("/api/docker/{host}/containers/{cid}/{action}", dependencies=[Depends(require_auth)])
async def container_action(host: str, cid: str, action: ContainerAction):
    try:
        name = await _docker(hub.action, host, cid, action)
    except HTTPException as e:
        activity.add(f"{action.replace('-', ' ')} on {host} failed: {e.detail}", ok=False)
        raise
    activity.add(f"{name}: {action.replace('-', ' ')} on {host}")
    return {"ok": True}


@app.get("/api/docker/{host}/containers/{cid}/logs", dependencies=[Depends(require_auth)])
async def container_logs(host: str, cid: str, tail: int = Query(200, ge=10, le=2000)):
    return {"logs": await _docker(hub.logs, host, cid, tail)}


@app.get("/api/docker/{host}/containers/{cid}/join", dependencies=[Depends(require_auth)])
async def container_join(host: str, cid: str):
    return await _docker(hub.join_info, host, cid)


# ---------- terminal ----------

class TerminalBody(BaseModel):
    cmd: str = Field(max_length=300)


@app.post("/api/terminal", dependencies=[Depends(require_auth)])
async def run_terminal(body: TerminalBody):
    return {"lines": await terminal.run(body.cmd, build_overview, hub)}
