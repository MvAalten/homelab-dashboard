"""A fake homelab for developing and testing the dashboard without real servers.

Starts:
  - a fake Proxmox API on http://127.0.0.1:9006 (token dashboard@pve!dashboard / secret "dev")
  - fake Docker APIs on 127.0.0.21:2375, 127.0.0.22:2375, 127.0.0.23:2375 (one per "VM")

Run:  python dev/mock_homelab.py     then point the backend at dev/config.dev.yaml
"""
import struct
import threading
import time

import uvicorn
from fastapi import FastAPI, Header, HTTPException, Request, Response

TOKEN = "PVEAPIToken=dashboard@pve!dashboard=dev"
START = time.time()
GB = 1024 ** 3

GUESTS = {
    101: dict(name="game-servers", type="qemu", status="running", cpu=0.41, maxcpu=4, mem=9.8 * GB, maxmem=16 * GB,
              tags="docker;games", ip="127.0.0.21", agent=True,
              config={"scsi0": "local-ssd:vm-101-disk-0,size=96G", "ide2": "local:iso/debian.iso,media=cdrom"},
              fs=(61 * GB, 94 * GB)),
    102: dict(name="media", type="qemu", status="running", cpu=0.12, maxcpu=4, mem=5.1 * GB, maxmem=8 * GB,
              tags="docker", ip="127.0.0.22", agent=True,
              config={"scsi0": "local-ssd:vm-102-disk-0,size=32G", "scsi1": "tank-hdd:vm-102-disk-1,size=2T"},
              fs=(1.21 * 1024 * GB, 2.03 * 1024 * GB)),
    103: dict(name="tools", type="lxc", status="running", cpu=0.03, maxcpu=2, mem=0.6 * GB, maxmem=2 * GB,
              tags="docker", ip="127.0.0.23", disk=6.2 * GB, maxdisk=16 * GB,
              config={"rootfs": "local-ssd:subvol-103-disk-0,size=16G"}),
    110: dict(name="windows", type="qemu", status="stopped", cpu=0, maxcpu=4, mem=0, maxmem=8 * GB, tags="",
              ip="127.0.0.30", agent=False, config={"sata0": "local-ssd:vm-110-disk-0,size=128G"}),
}
STORAGE = [
    dict(storage="local-ssd", plugintype="lvmthin", disk=186 * GB, maxdisk=465 * GB),
    dict(storage="tank-hdd", plugintype="zfspool", disk=1.38 * 1024 * GB, maxdisk=3.6 * 1024 * GB),
    dict(storage="local", plugintype="dir", disk=14 * GB, maxdisk=94 * GB),
]

px = FastAPI()


def auth(a: str):
    if a != TOKEN:
        raise HTTPException(401, "invalid token")


@px.get("/api2/json/cluster/resources")
def resources(authorization: str = Header("")):
    auth(authorization)
    up = int(time.time() - START)
    data = [dict(type="node", node="pve", status="online", cpu=0.23, maxcpu=12, mem=21.4 * GB, maxmem=32 * GB,
                 disk=412 * GB, maxdisk=931 * GB, uptime=1_050_000 + up)]
    for vmid, g in GUESTS.items():
        on = g["status"] == "running"
        data.append(dict(type=g["type"], vmid=vmid, node="pve", name=g["name"], status=g["status"],
                         cpu=g["cpu"] if on else 0, maxcpu=g["maxcpu"], mem=g["mem"] if on else 0, maxmem=g["maxmem"],
                         disk=g.get("disk", 0), maxdisk=g.get("maxdisk", 0), uptime=(260_000 + up) if on else 0,
                         tags=g["tags"]))
    data.append(dict(type="qemu", vmid=9000, node="pve", name="debian-template", template=1, status="stopped"))
    for st in STORAGE:
        data.append(dict(type="storage", node="pve", status="available", shared=0, content="images,rootdir", **st))
    return {"data": data}


@px.get("/api2/json/nodes/{node}/{kind}/{vmid}/config")
def config(node: str, kind: str, vmid: int, authorization: str = Header("")):
    auth(authorization)
    return {"data": GUESTS[vmid]["config"]}


@px.get("/api2/json/nodes/{node}/disks/list")
def disks(node: str, authorization: str = Header("")):
    auth(authorization)
    return {"data": [{"devpath": "/dev/nvme0n1", "type": "nvme"}, {"devpath": "/dev/sda", "type": "hdd"}]}


@px.get("/api2/json/nodes/{node}/qemu/{vmid}/agent/network-get-interfaces")
def agent_net(node: str, vmid: int, authorization: str = Header("")):
    auth(authorization)
    g = GUESTS[vmid]
    if not g.get("agent") or g["status"] != "running":
        raise HTTPException(500, "QEMU guest agent is not running")
    return {"data": {"result": [
        {"name": "lo", "ip-addresses": [{"ip-address-type": "ipv4", "ip-address": "127.0.0.1"}]},
        {"name": "docker0", "ip-addresses": [{"ip-address-type": "ipv4", "ip-address": "172.17.0.1"}]},
        {"name": "eth0", "ip-addresses": [{"ip-address-type": "ipv4", "ip-address": g["ip"]}]}]}}


@px.get("/api2/json/nodes/{node}/qemu/{vmid}/agent/get-fsinfo")
def agent_fs(node: str, vmid: int, authorization: str = Header("")):
    auth(authorization)
    g = GUESTS[vmid]
    if not g.get("agent") or g["status"] != "running":
        raise HTTPException(500, "QEMU guest agent is not running")
    used, total = g["fs"]
    return {"data": {"result": [{"type": "ext4", "mountpoint": "/", "used-bytes": used, "total-bytes": total,
                                 "disk": [{"serial": f"disk{vmid}"}]},
                                {"type": "tmpfs", "mountpoint": "/run", "used-bytes": 1, "total-bytes": 2}]}}


@px.get("/api2/json/nodes/{node}/lxc/{vmid}/interfaces")
def lxc_net(node: str, vmid: int, authorization: str = Header("")):
    auth(authorization)
    return {"data": [{"name": "lo", "inet": "127.0.0.1/8"}, {"name": "eth0", "inet": GUESTS[vmid]["ip"] + "/24"}]}


@px.post("/api2/json/nodes/{node}/{kind}/{vmid}/status/{action}")
def power(node: str, kind: str, vmid: int, action: str, authorization: str = Header("")):
    auth(authorization)
    GUESTS[vmid]["status"] = "running" if action in ("start", "reboot") else "stopped"
    return {"data": f"UPID:pve:{vmid}:{action}"}


@px.get("/api2/json/nodes/{node}/rrddata")
def rrd(node: str, timeframe: str = "hour", cf: str = "AVERAGE", authorization: str = Header("")):
    auth(authorization)
    import math
    return {"data": [{"time": i, "cpu": 0.2 + 0.08 * math.sin(i / 3)} for i in range(70)]}


def make_docker(containers: dict) -> FastAPI:
    app = FastAPI()

    def find(cid):
        for k, c in containers.items():
            if k.startswith(cid) or c["name"] == cid:
                return k, c
        raise HTTPException(404, "no such container")

    @app.get("/version")
    @app.get("/v{ver}/version")
    def version(ver: str = ""):
        return {"ApiVersion": "1.45", "Version": "27.0.0"}

    @app.get("/v{ver}/containers/json")
    def lst(ver: str, all: str = "0", size: str = "0"):
        out = []
        for k, c in containers.items():
            item = {"Id": k, "Names": ["/" + c["name"]], "Image": c["image"], "State": c["state"],
                    "Status": "Up 2 days" if c["state"] == "running" else "Exited (0) 5 hours ago",
                    "Labels": c["labels"], "Ports": [{"PrivatePort": p, "PublicPort": p, "Type": "tcp"} for p in c["ports"]]}
            if size in ("1", "true", "True"):
                item["SizeRw"] = c["size"]
            out.append(item)
        return out

    @app.get("/v{ver}/containers/{cid}/json")
    def inspect(ver: str, cid: str):
        k, c = find(cid)
        return {"Id": k, "Name": "/" + c["name"], "State": {"Status": c["state"]},
                "Config": {"Tty": False, "Labels": c["labels"], "Env": c.get("env", [])},
                "NetworkSettings": {"Ports": {f"{p}/tcp": [{"HostIp": "0.0.0.0", "HostPort": str(p)}] for p in c["ports"]}}}

    @app.post("/v{ver}/containers/{cid}/{action}")
    def act(ver: str, cid: str, action: str):
        _, c = find(cid)
        c["state"] = "exited" if action in ("stop", "kill") else "running"
        return Response(status_code=204)

    @app.get("/v{ver}/containers/{cid}/stats")
    def stats(ver: str, cid: str):
        _, c = find(cid)
        return {"cpu_stats": {"cpu_usage": {"total_usage": int(c["cpu"] * 1e6)}, "system_cpu_usage": 100_000_000, "online_cpus": 4},
                "precpu_stats": {"cpu_usage": {"total_usage": 0}, "system_cpu_usage": 0},
                "memory_stats": {"usage": c["mem"] + 50_000_000, "limit": 8 * GB, "stats": {"inactive_file": 50_000_000}}}

    @app.get("/v{ver}/containers/{cid}/logs")
    def logs(ver: str, cid: str):
        _, c = find(cid)
        body = b""
        for line in c.get("logs", ["[info] running"]):
            msg = f"2026-12-18T12:00:00Z {line}\n".encode()
            body += struct.pack(">BxxxL", 1, len(msg)) + msg
        return Response(content=body, media_type="application/vnd.docker.raw-stream")

    return app


def ct(name, image, state="running", ports=(), cpu=1.0, mem=100, size=20, game=False, labels=None, **extra):
    lab = {"com.docker.compose.project": extra.pop("project", "default")}
    if game:
        lab["homelab.game"] = "true"
    lab.update(labels or {})
    return name + "0" * 20, dict(name=name, image=image, state=state, ports=list(ports), cpu=cpu,
                                 mem=mem * 1024 * 1024, size=size * 1024 * 1024, labels=lab, **extra)


HOSTS = {
    "127.0.0.21": dict([
        ct("minecraft", "itzg/minecraft-server", ports=[25565], cpu=18.2, mem=4100, size=3200, game=True, project="games",
           labels={"homelab.stop-timeout": "90"},
           logs=["[Server] Starting minecraft server version 1.21", "[Server] Done (18.2s)! For help, type \"help\""]),
        ct("valheim", "lloesche/valheim-server", ports=[2456], cpu=9.4, mem=2600, size=1900, game=True, project="games",
           labels={"homelab.password-env": "SERVER_PASS", "homelab.public": "true"}, env=["SERVER_PASS=ashlands-wolf-42"]),
        ct("terraria", "ryshe/terraria", state="exited", ports=[7777], size=640, game=True, project="games",
           labels={"homelab.password-env": "PASSWORD"}, env=["PASSWORD=sky-island-7731"]),
        ct("factorio", "factoriotools/factorio", ports=[34197], cpu=7.8, mem=1900, size=1100, game=True, project="games"),
        ct("docker-socket-proxy", "tecnativa/docker-socket-proxy", ports=[2375], project="agent"),
    ]),
    "127.0.0.22": dict([
        ct("jellyfin", "jellyfin/jellyfin", ports=[8096], cpu=6.1, mem=1200, size=820, project="media"),
        ct("sonarr", "linuxserver/sonarr", ports=[8989], cpu=0.8, mem=310, size=210, project="media"),
        ct("qbittorrent", "linuxserver/qbittorrent", state="exited", ports=[8080], size=180, project="media"),
    ]),
    "127.0.0.23": dict([
        ct("pihole", "pihole/pihole", ports=[80], cpu=0.4, mem=120, size=95, project="tools", labels={"homelab.path": "/admin"}),
        ct("uptime-kuma", "louislam/uptime-kuma", ports=[3001], cpu=1.1, mem=140, size=160, project="tools"),
    ]),
}


def serve(app, host, port):
    uvicorn.Server(uvicorn.Config(app, host=host, port=port, log_level="warning")).run()


if __name__ == "__main__":
    threads = [threading.Thread(target=serve, args=(make_docker(c), ip, 2375), daemon=True) for ip, c in HOSTS.items()]
    for t in threads:
        t.start()
    print("fake Proxmox on http://127.0.0.1:9006, fake Docker on 127.0.0.21-23:2375")
    serve(px, "127.0.0.1", 9006)
