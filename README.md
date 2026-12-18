# Homelab Dashboard

A dark, grimy dashboard for a Proxmox homelab. It shows every VM and LXC, the Docker containers inside them, storage and disks, and lets you start, stop and check everything with a button.

Three looks, each with its own layout:

| Theme | Layout |
|---|---|
| **Neon Rot** (cyberpunk) | side nav, host stats strip, one table of every container |
| **Deep Orbit** (space) | mission control: host as a planet, VMs in orbit, containers as moons; click a VM for a spinnable revolver of its containers |
| **Lakeside** (Silent Hill 2) | grimy paper map with running machines circled in red, plus a stack of memo cards |

Pick one under Customize (the sliders / Config / settings button). Your choice is saved in the browser.

```
Browser ─► web (nginx + React) ─► backend (FastAPI) ─┬─► Proxmox API    (VMs, LXCs, storage, power)
                                                      ├─► docker-socket-proxy on each Docker VM
                                                      └─► Tailscale API  (optional, names + IPs)
```

## What it can do

- **Machines:** CPU, RAM, disks (with SSD/HDD), uptime, LAN + Tailscale address. Start, shut down, reboot, force stop.
- **Docker containers:** found automatically on every VM/LXC tagged `docker`. Live CPU/RAM/disk, logs, start/stop/restart, web UI links on LAN and Tailscale.
- **Game servers:** marked with a label. Save & stop, force stop, and join info with the addresses and password.
- **Storage pools:** how full they are, SSD or HDD, and which machines use them.
- **Terminal:** a fixed set of safe commands (`help`, `status`, `vms`, `cts`, `logs`, `disk`, `genpass`). It is **not** a shell.
- **Activity log:** everything done from the dashboard.

## Setup

### 1. A limited Proxmox API token (Proxmox host shell)

The token can look at everything and power guests on/off. It can't create, delete or reconfigure anything.

```bash
# Proxmox VE 9
pveum role add DashboardRole -privs "VM.Audit VM.PowerMgmt Sys.Audit Datastore.Audit VM.GuestAgent.Audit"
# Proxmox VE 8: use VM.Monitor instead of VM.GuestAgent.Audit

pveum user add dashboard@pve
pveum acl modify / --users dashboard@pve --roles DashboardRole
pveum user token add dashboard@pve dashboard --privsep 0
```

Copy the `value` it prints. That's your token secret, and you only see it once.

### 2. Docker VMs (only where you run Docker)

1. Give the VM the tag **`docker`** in Proxmox (VM → Summary → pencil icon next to Tags).
2. On that VM, run the socket proxy: copy `agent/docker-compose.yml` there and run `docker compose up -d`.
3. Make sure the dashboard can find its IP:
   - **LXC:** works automatically.
   - **VM:** either a static IP in the VM's **Cloud-Init** tab, or the QEMU guest agent (`apt install qemu-guest-agent`, then VM → Options → QEMU Guest Agent → Enabled, and reboot).
4. **Lock down port 2375.** Anyone who can reach it can read your containers' settings (passwords in env vars too).
   - Start the proxy with `PROXY_BIND=<this VM's LAN IP> docker compose up -d`.
   - Allow only the dashboard. Docker skips ufw for published ports, so use the Proxmox firewall on the VM, or:
     ```bash
     sudo iptables -I DOCKER-USER -p tcp --dport 2375 ! -s <dashboard-ip> -j DROP
     ```

### 3. Game servers (optional)

Add labels in their compose file. See `examples/game-server-compose.yml`:

```yaml
labels:
  homelab.game: "true"                  # Save & stop / Force stop / join info
  homelab.stop-timeout: "90"            # seconds a save & stop may take
  homelab.password-env: "SERVER_PASS"   # show this env var as the join password
  homelab.public: "true"                # joinable from the internet (port-forwarded)
```

**Save & stop** gives the server a normal stop and waits for it to save, up to the timeout. **Force stop** kills it after 1 second.

### 4. Run the dashboard (in a small LXC or VM)

```bash
cp .env.example .env                 # token secret, dashboard password, optional Tailscale key
cp config.example.yaml config.yaml   # Proxmox URL, storage types
docker compose up -d --build
```

Open `http://<dashboard-ip>:8080`.

### Keep it private

Only use it on your LAN or over Tailscale, and never port-forward it: it can turn your servers off. Always set `DASHBOARD_PASSWORD`. Set `DASHBOARD_BIND` in `.env` to the LAN or Tailscale IP it should listen on. Ten wrong passwords in five minutes lock the login for a while.

## Development without a homelab

`dev/mock_homelab.py` fakes a Proxmox host plus three Docker VMs:

```bash
pip install -r backend/requirements.txt
python dev/mock_homelab.py &
cd backend && CONFIG_PATH=../dev/config.dev.yaml PROXMOX_TOKEN_SECRET=dev uvicorn app.main:app --reload &
cd frontend && npm install && npm run dev      # http://localhost:5173
```

Tests: `cd backend && python -m pytest -q`

## API

All endpoints except `/api/login` and `/api/health` need `Authorization: Bearer <token>` from `/api/login`.

| Method | Path | |
|---|---|---|
| POST | `/api/login` | `{password}` → `{token}` |
| GET | `/api/overview` | nodes, guests (with containers, disks, IPs), storage pools, activity |
| POST | `/api/proxmox/{node}/{qemu\|lxc}/{vmid}/power/{start\|shutdown\|stop\|reboot}` | |
| GET | `/api/proxmox/{node}/rrd` | host CPU history |
| GET | `/api/docker/{host}/stats` | CPU/RAM per running container |
| POST | `/api/docker/{host}/containers/{id}/{start\|stop\|restart\|save-stop\|force-stop}` | |
| GET | `/api/docker/{host}/containers/{id}/logs` | |
| GET | `/api/docker/{host}/containers/{id}/join` | game server ports + password |
| POST | `/api/terminal` | `{cmd}` → lines |
