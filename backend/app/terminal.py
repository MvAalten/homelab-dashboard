"""The dashboard terminal: a fixed list of read-only commands. Never a shell."""
import asyncio
import secrets
import shlex
import string

from docker.errors import DockerException

HELP = [
    ("status", "guests and containers at a glance"),
    ("vms", "every VM and LXC with its state"),
    ("cts [machine]", "containers, optionally on one machine"),
    ("logs <container> [lines]", "last log lines (default 40, max 400)"),
    ("disk", "storage pools and free space"),
    ("genpass [length]", "strong random password (default 24)"),
    ("help", "this list"),
]
PASS_CHARS = string.ascii_letters.replace("l", "").replace("I", "").replace("O", "") + "23456789!@#$%^&*-_=+"


def _gb(b) -> str:
    return f"{(b or 0) / 1024 ** 3:.1f}"


async def run(raw: str, overview, hub) -> list[dict]:
    """overview: async () -> the /api/overview dict. Returns lines as {k: out|ok|err|muted, t: text}."""
    out = []
    say = lambda t, k="out": out.append({"k": k, "t": t})
    try:
        parts = shlex.split(raw.strip())
    except ValueError:
        return [{"k": "err", "t": "could not read that command (unclosed quote?)"}]
    if not parts:
        return []
    cmd, args = parts[0].lower(), parts[1:]

    if cmd == "help":
        for name, text in HELP:
            say(f"{name:<26}{text}")
    elif cmd == "genpass":
        try:
            n = max(8, min(128, int(args[0]))) if args else 24
        except ValueError:
            return [{"k": "err", "t": "length must be a number"}]
        say("".join(secrets.choice(PASS_CHARS) for _ in range(n)), "ok")
        say(f"{n} characters · select it to copy", "muted")
    elif cmd in ("status", "vms", "cts", "disk"):
        data = await overview()
        guests = data["guests"]
        cts = [(g["name"], c) for g in guests for b in g.get("docker") or [] for c in b["containers"]]
        cts += [(b["host"], c) for b in data["docker_unmapped"] for c in b["containers"]]
        if cmd == "status":
            say(f"guests      {sum(g['status'] == 'running' for g in guests)}/{len(guests)} running")
            say(f"containers  {sum(c['state'] == 'running' for _, c in cts)}/{len(cts)} running")
            problems = [b for g in guests for b in g.get("docker") or [] if b.get("error")]
            if data["errors"].get("proxmox"):
                say(data["errors"]["proxmox"], "err")
            for b in problems:
                say(f"{b['host']}: {b['error']}", "err")
            if not problems and not data["errors"].get("proxmox"):
                say("all docker hosts reachable", "ok")
        elif cmd == "vms":
            for g in guests:
                kind = "LXC" if g["type"] == "lxc" else "VM"
                say(f"{g['vmid']:<6}{kind:<5}{(g['name'] or '?'):<22}{g['status']}", "ok" if g["status"] == "running" else "muted")
        elif cmd == "cts":
            wanted = args[0] if args else None
            shown = [(h, c) for h, c in cts if not wanted or h == wanted]
            if not shown:
                say(f"no containers{' on ' + wanted if wanted else ''}", "muted")
            for h, c in shown:
                say(f"{c['name']:<24}{h:<18}{c['state']}", "ok" if c["state"] == "running" else "muted")
        else:
            for p in data["pools"]:
                pct = round((p["used"] or 0) / p["total"] * 100) if p.get("total") else 0
                say(f"{p['name']:<14}{(p['type'] or '?'):<5}{_gb(p['used']):>8} / {_gb(p['total'])} GB  ({pct}%)")
    elif cmd == "logs":
        if not args:
            return [{"k": "err", "t": "usage: logs <container> [lines]"}]
        try:
            lines = max(1, min(400, int(args[1]))) if len(args) > 1 else 40
        except ValueError:
            return [{"k": "err", "t": "lines must be a number"}]
        hits = await asyncio.to_thread(hub.find, args[0])
        if not hits:
            return [{"k": "err", "t": f'no container called "{args[0]}"'}]
        if len(hits) > 1:
            say(f"{args[0]} exists on {len(hits)} machines, showing {hits[0][0]}", "muted")
        host, cid = hits[0]
        try:
            text = await asyncio.to_thread(hub.logs, host, cid, lines)
        except DockerException as e:
            return [{"k": "err", "t": f"could not read logs: {e}"}]
        for line in text.splitlines()[-lines:]:
            say(f"{args[0]} | {line}")
        if not text.strip():
            say(f"{args[0]} | (no output yet)", "muted")
    else:
        say(f"unknown command: {cmd} · type help", "err")
    return out
