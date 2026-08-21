# Pi Livecraft — Tailnet Deployment Plan

**Target host:** `lucky-fox` (100.117.101.42), tailnet `tail3ca34c.ts.net`
**Result URL:** `https://lucky-fox.tail3ca34c.ts.net` (port TBD — see Step 3)
**Repo:** /home/yash/Agent/project/pi-livecraft (fork of sebastienservouze/pi-livecraft)

## Architecture (what we're deploying)

```
Browser (any tailnet device)
  → https://lucky-fox.tail3ca34c.ts.net      (Tailscale Serve: TLS, tailnet-only)
  → 127.0.0.1:43121  backend (serves built frontend + /api, hard-bound localhost)
  → 127.0.0.1:43120  manager (spawns/owns Pi processes, JSON Lines)
  → pi --mode rpc    (Pi with full extension+package+skill discovery)
```

No code changes required — all binds are 127.0.0.1, Tailscale Serve proxies to localhost.

## Readiness evidence (all [CONFIRMED], gathered this session)

| Item | Status | Evidence |
|---|---|---|
| Fork | WyrdWerk/pi-livecraft | gh repo fork succeeded |
| Clone | /home/yash/Agent/project/pi-livecraft | git clone + remote verified |
| npm install | OK | completed, only audit warnings |
| Build on Node 22.23.1 | OK | `npm run build`: tsc -b + vite build green (author declares >=24; runtime proven below) |
| Runtime on Node 22 | OK | smoke test: /api/health → {"ok":true,"managerConnected":true}; session created; snapshot commands include `fabric` + all packages (autoresearch, reason, namespace, pi-vcc, retry, llama, memory-relay, cursor-*, recurse-status, session-export, livecraft-quotas) |
| Pi | 0.84.1 at /home/yash/Agent/.local/bin/pi, providers configured | pi --version, settings.json |
| Ports | 43120/43121/5173 free | ss -tlnp |
| Tailscale | 1.102.2, node online; serve already used (10000→6767, 28450→28450) | tailscale status/serve status |
| systemd | 259 available | systemctl --version |

## Implementation steps

### 1. systemd unit (process supervision)

The manager supervisor auto-relaunches the manager on unexpected exit with bounded exponential backoff (1s → 30s); systemd remains the outer restart layer for the backend process.

`/etc/systemd/system/pi-livecraft.service`:

```ini
[Unit]
Description=Pi Livecraft (Pi web client)
After=network-online.target tailscaled.service
Wants=network-online.target

[Service]
Type=simple
User=yash
WorkingDirectory=/home/yash/Agent/project/pi-livecraft
# node lives in .hermes, pi in .local/bin — neither is in systemd's default PATH
Environment=PATH=/home/yash/Agent/.hermes/node/bin:/home/yash/Agent/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ExecStart=/home/yash/Agent/.local/bin/npm run start
Restart=always
RestartSec=3
# Keep /api stream (SSE) alive
TimeoutStopSec=15

[Install]
WantedBy=multi-user.target
```

`npm run start` = build (1s) + backend + manager concurrently. Optional hardening later: split into two units or run node directly; not needed day one.

### 2. Enable + start

```bash
sudo cp pi-livecraft.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now pi-livecraft
```

### 3. Expose on the tailnet

```bash
tailscale serve --bg 43121
tailscale serve status     # read the actual URL
```

Note: this node already serves 10000→6767 and 28450→28450, so 443 may be taken by another app; if so, pick an explicit port matching the existing pattern (e.g. `tailscale serve --bg --https=28451 43121`). The URL then becomes https://lucky-fox.tail3ca34c.ts.net:<port>. Entry persists across reboots (tailscaled-owned config).

### 4. Post-deploy verification (proven commands from smoke test)

```bash
curl -s http://127.0.0.1:43121/api/health                    # {"ok":true,"managerConnected":true}
curl -s https://lucky-fox.tail3ca34c.ts.net | head -c 200     # HTML (lang="fr" default)
# E2E extension check through Livecraft's own API:
SID=$(curl -s -X POST http://127.0.0.1:43121/api/sessions -H 'Content-Type: application/json' -d '{"cwd":"/home/yash/Agent/project/pi-livecraft"}' | jq -r .sessionId)
curl -s http://127.0.0.1:43121/api/sessions/$SID/snapshot | jq -r '[.commands[]?.name] | contains(["fabric"])'  # true
curl -s -X POST http://127.0.0.1:43121/api/sessions/$SID/close -H 'Content-Type: application/json' -d '{}'
```

Then open the URL from a second tailnet device (phone/laptop) and drive one real prompt.

## Ops notes (evidence-backed)

- **No auth** — fine on a personal tailnet. Never enable Funnel (would expose to the internet). If the tailnet grows, add an ACL on `lucky-fox:443`/port for this app.
- **UI default language is French** (root HTML `lang="fr"`, French strings in session-analysis) — fork change if it bothers you.
- **API quirk:** `POST /api/sessions/:id/close` requires a JSON body (returned "Invalid JSON body" on empty body) — UI sends one; only matters for manual curl.
- **Browser prefs** (themes, shortcuts, drafts) live in localStorage — per device, not shared across tailnet clients.
- **Updates:** `git fetch upstream && git merge upstream/main && npm install && npm run build && sudo systemctl restart pi-livecraft` (upstream is bugfix-only).
- **Node version:** Node 22.23.1 proven working end-to-end today. Author declares >=24; the nvm v24.18.0 dir is empty (stale), so if we want 24: `nvm install 24` then point the unit PATH at it. Not required for go-live.
- **Optional convenience:** `npm link` in the repo makes `pi-livecraft` launchable from any directory (README's dev workflow).

## Known unknowns to accept

- Interactive `ctx.ui` dialogs from pi-fabric's /fabric settings: Livecraft renders standard select/confirm/input/editor dialogs, but custom TUI components may not render over the web. [UNCERTAIN — needs a live test]
- Tailscale Serve SSE passthrough for /api/events: standard behavior for its HTTP proxy, but the live-prompt smoke test above is the first real check. [VERIFYING at go-live]

## Deployment record — EXECUTED (2026-08-10)

**Status: LIVE** — https://lucky-fox.tail3ca34c.ts.net (root path, 443 free)

### Actuals vs plan (corrections learned)

| Item | Planned | Actual |
|---|---|---|
| Service user | yash | **agent** — /home/yash/Agent is owned by agent:agent (mode 770); yash cannot traverse it (exec failed with EACCES). agent owns pi config, repo, node, pi binary |
| HOME | (not specified) | **HOME=/home/yash/Agent** — agent's passwd home; wrong HOME makes Pi spawn with a fresh, unconfigured profile (no providers/extensions) |
| Session API field | .sessionId | response uses **.id** |
| Serve URL | port TBD | root **https://lucky-fox.tail3ca34c.ts.net** (443 free; pre-existing /hermes → 9120 route coexists, no conflict) |

### Verified through the Tailscale HTTPS URL (all [CONFIRMED])
- `GET /api/health` → {"ok":true,"managerConnected":true}
- `GET /` → app HTML served
- Session create → snapshot → **fabric present, 193 commands, providers exposed** (cursor, openai-codex, inferx-*) — via TLS
- **SSE /api/events streams through Tailscale Serve** (manager_connected/manager_status frames received)
- Service: active, NRestarts=0, Restart=always (systemd is the crash-recovery layer)
- Close session: {"closed":true} (with JSON body)

### Commands used
```bash
sudo tee /etc/systemd/system/pi-livecraft.service  # User=agent, HOME=/home/yash/Agent, PATH incl. .hermes/node/bin + .local/bin
sudo systemctl daemon-reload && sudo systemctl enable --now pi-livecraft
tailscale serve --bg 43121
tailscale serve status   # https://lucky-fox.tail3ca34c.ts.net/ → 127.0.0.1:43121
```

### Post-deploy notes
- Restart loop during the yash→agent fix showed as "activating" + exit-code 203; the fix was User=agent (EACCES root cause). NRestarts=0 since.
- Node 22.23.1 runtime: proven across build + full stack + HTTPS E2E.
- Browser check still recommended from a second tailnet device (phone/laptop): load the URL, send one prompt, watch streaming + a tool call render.



## Incident log: missing models in the UI (2026-08-10 ~22:30)

**Report:** UI showed only 24 models (cursor 12, openai-codex 7, inferx 5) — "looks like cursor models, not all of our models".

**Root cause (proven):** laggingway-dynamic extension (~/.pi/agent/extensions/laggingway-dynamic.ts) registers the laggingway-inference provider ONLY from a live GET {baseUrl}/models fetch; on any failure it returns WITHOUT registering (static models.json is merged only as capability metadata). The fetch requires LAGGINGWAY_API_KEY (or BIFROST_API_KEY_PI) sent as Bearer — the gateway (http://10.201.96.4:8083/v1) returns 401 "virtual key is required" without it. The systemd service env had neither var (interactive shell does, injected by session harness), so the service-spawned Pi had no laggingway provider.

**Reproduction evidence:** env -i probe (service env only) = 24 models, no laggingway; full-env probe = 195 with laggingway-inference: 171.

**Fix applied:** /etc/pi-livecraft.env (root:root 600) with LAGGINGWAY_API_KEY + BIFROST_API_KEY_PI; unit now has EnvironmentFile=/etc/pi-livecraft.env. After restart: laggingway-inference: 171, total 195 (verified via localhost AND the tailnet HTTPS URL). Service active, NRestarts=0.

**Lesson:** systemd services lose shell-injected env vars — check provider credential dependencies (env-var-resolved API keys in extensions) when deploying any Pi-based service.

