"""Talks to the Docker Engine on several VMs, each through a docker-socket-proxy.

Game servers are marked with container labels (e.g. in docker-compose):
  homelab.game: "true"                  -> gets Save & stop / Force stop and join info
  homelab.stop-timeout: "90"            -> seconds a save & stop may take (default 60)
  homelab.password-env: "SERVER_PASS"   -> env var that holds the join password
  homelab.public: "true"                -> port-forwarded, joinable from the internet
"""
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import docker
import requests
from docker.errors import DockerException, NotFound

# A host that went offline after we connected raises requests errors, not DockerException.
DOWN = (DockerException, requests.RequestException)

from .config import DockerHost


class UnknownHost(Exception):
    pass


class HiddenContainer(Exception):
    pass


class NotAGameServer(Exception):
    pass


def _cpu_percent(s: dict) -> float:
    cpu, pre = s.get("cpu_stats", {}), s.get("precpu_stats", {})
    cpu_delta = cpu.get("cpu_usage", {}).get("total_usage", 0) - pre.get("cpu_usage", {}).get("total_usage", 0)
    sys_delta = cpu.get("system_cpu_usage", 0) - pre.get("system_cpu_usage", 0)
    online = cpu.get("online_cpus") or len(cpu.get("cpu_usage", {}).get("percpu_usage") or []) or 1
    if cpu_delta > 0 and sys_delta > 0:
        return round(cpu_delta / sys_delta * online * 100, 1)
    return 0.0


def _memory(s: dict) -> tuple[int, int]:
    m = s.get("memory_stats", {})
    usage = m.get("usage", 0)
    st = m.get("stats", {})
    usage -= st.get("inactive_file", st.get("cache", 0))  # same as `docker stats`
    return max(usage, 0), m.get("limit", 0)


def _safe_path(p: str) -> str:
    """Only a plain path like /admin: never something that changes the link's host."""
    p = str(p or "")
    if not p.startswith("/") or p.startswith("//") or any(ch in p for ch in "@\\ \t\n"):
        return ""
    return p[:200]


def _truthy(v) -> bool:
    return str(v or "").strip().lower() in ("1", "true", "yes", "on")


class DockerHub:
    def __init__(self, hosts: list[DockerHost], hidden: set[str]):
        self.static = list(hosts)
        self.hosts: dict[str, DockerHost] = {h.name: h for h in hosts}
        self.hidden = hidden
        self._clients: dict[str, docker.DockerClient] = {}
        self._lock = threading.Lock()
        self._pool = ThreadPoolExecutor(max_workers=8)
        self._sizes: dict[str, tuple[float, dict]] = {}

    def set_hosts(self, hosts: list[DockerHost]):
        """Replace the host list (static + discovered). Drops connections whose address changed."""
        new = {h.name: h for h in hosts}
        with self._lock:
            for name, old in list(self.hosts.items()):
                if name not in new or new[name].url != old.url:
                    self._drop_client(name)
            self.hosts = new

    def _client(self, name: str) -> docker.DockerClient:
        host = self.hosts.get(name)
        if host is None:
            raise UnknownHost(name)
        c = self._clients.get(name)
        if c is None:
            c = docker.DockerClient(base_url=host.url, timeout=10)  # created lazily: an offline VM can't break startup
            self._clients[name] = c
        return c

    def _drop_client(self, name: str):
        c = self._clients.pop(name, None)
        if c:
            try:
                c.close()
            except Exception:
                pass

    def _sizes_for(self, name: str) -> dict:
        """Disk size per container (writable layer). Slow on Docker's side, so cached for 2 minutes."""
        cached = self._sizes.get(name)
        if cached and time.time() - cached[0] < 120:
            return cached[1]
        try:
            raw = self._client(name).api.containers(all=True, size=True)
            sizes = {c["Id"][:12]: c.get("SizeRw") or 0 for c in raw}
        except DOWN:
            sizes = cached[1] if cached else {}
        self._sizes[name] = (time.time(), sizes)
        return sizes

    def list_containers(self, name: str) -> list[dict]:
        try:
            raw = self._client(name).api.containers(all=True)
        except DOWN as e:
            self._drop_client(name)
            raise DockerException(str(e)) from e
        sizes = self._sizes.get(name, (0, {}))[1]
        out = []
        for c in raw:
            cname = (c.get("Names") or ["/?"])[0].lstrip("/")
            if cname in self.hidden:
                continue
            labels = c.get("Labels") or {}
            ports = sorted({p["PublicPort"] for p in c.get("Ports") or [] if p.get("PublicPort")})
            cid = c["Id"][:12]
            out.append({
                "id": cid,
                "name": cname,
                "image": c.get("Image"),
                "state": c.get("State"),
                "status": c.get("Status"),
                "project": labels.get("com.docker.compose.project"),
                "ports": ports,
                "game": _truthy(labels.get("homelab.game")),
                "public": _truthy(labels.get("homelab.public")),
                "web": not _truthy(labels.get("homelab.game")) and _truthy(labels.get("homelab.web", "true")),
                "path": _safe_path(labels.get("homelab.path", "")),
                "size": sizes.get(cid),
            })
        out.sort(key=lambda c: ((c["project"] or "~"), c["name"]))
        return out

    def refresh_sizes(self, name: str):
        self._sizes_for(name)

    def _inspect(self, name: str, cid: str) -> dict:
        info = self._client(name).api.inspect_container(cid)
        if info["Name"].lstrip("/") in self.hidden:
            raise HiddenContainer(cid)
        return info

    def action(self, name: str, cid: str, action: str):
        info = self._inspect(name, cid)
        labels = info.get("Config", {}).get("Labels") or {}
        api = self._client(name).api
        if action == "start":
            api.start(cid)
        elif action == "stop":
            api.stop(cid, timeout=30)
        elif action == "restart":
            api.restart(cid, timeout=30)
        elif action in ("save-stop", "force-stop"):
            if not _truthy(labels.get("homelab.game")):
                raise NotAGameServer(cid)
            if action == "save-stop":
                # A graceful stop: the server gets SIGTERM and time to save its world before Docker kills it.
                try:
                    timeout = max(10, min(600, int(labels.get("homelab.stop-timeout", 60))))
                except ValueError:
                    timeout = 60
                api.stop(cid, timeout=timeout)
            else:
                api.stop(cid, timeout=1)  # no time to save
        return info["Name"].lstrip("/")

    def join_info(self, name: str, cid: str) -> dict:
        """Ports and (if configured) the password of a game server."""
        info = self._inspect(name, cid)
        cfg = info.get("Config", {})
        labels = cfg.get("Labels") or {}
        if not _truthy(labels.get("homelab.game")):
            raise NotAGameServer(cid)
        password = None
        env_name = labels.get("homelab.password-env")
        if env_name:
            for item in cfg.get("Env") or []:
                k, _, v = item.partition("=")
                if k == env_name:
                    password = v or None
        ports = sorted({int(b[0]["HostPort"]) for b in (info.get("NetworkSettings", {}).get("Ports") or {}).values()
                        if b and b[0].get("HostPort")})
        return {"ports": ports, "password": password, "passwordConfigured": bool(env_name),
                "public": _truthy(labels.get("homelab.public"))}

    def logs(self, name: str, cid: str, tail: int) -> str:
        self._inspect(name, cid)
        raw = self._client(name).api.logs(cid, tail=tail, timestamps=True)
        return raw.decode("utf-8", errors="replace")

    def find(self, container_name: str) -> list[tuple[str, str]]:
        """(host, id) of every container with this name, across all hosts."""
        hits = []
        for host in list(self.hosts):
            try:
                for c in self.list_containers(host):
                    if c["name"] == container_name:
                        hits.append((host, c["id"]))
            except DOWN:
                pass
        return hits

    def stats(self, name: str) -> dict[str, dict]:
        """CPU/RAM for every running container, fetched in parallel (each call takes ~1s)."""
        api = self._client(name).api
        running = [c for c in self.list_containers(name) if c["state"] == "running"]

        def one(c):
            try:
                s = api.stats(c["id"], stream=False)
                used, limit = _memory(s)
                return c["id"], {"cpu": _cpu_percent(s), "mem": used, "maxmem": limit}
            except DOWN:
                return c["id"], None

        return {cid: v for cid, v in self._pool.map(one, running) if v}
