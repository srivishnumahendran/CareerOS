# Deployment, operation and rollback

CareerOS runs as a public demo on its **own** Amazon Lightsail instance, using the same pattern as TraceLens:
- Docker Compose runs two containers: Caddy and CareerOS.
- Caddy serves HTTPS with a Let's Encrypt certificate for the static IP address, so no domain is needed.
- The CareerOS image serves the built React app and the Express API together.

It is a **temporary-session demo**: there are no accounts and no database, and the server keeps no profiles permanently. Nothing here touches the TraceLens instance (`tracelens-1`) or its configuration.

## Current deployment

| Item | Value |
|---|---|
| Live demo | `https://<static-ip>/` (recorded in `VERIFICATION_STATUS.md` after deployment) |
| GitHub | Private repository `careeros` (URL recorded in `README.md`) |
| Region / instance | ap-southeast-2 (Sydney), `careeros-1`, Ubuntu 24.04 LTS, bundle `micro_3_2` (1 GB RAM, 2 vCPU burstable, 40 GB disk, 1 TB transfer, public IPv4) |
| Running build | `GET /api/health` → `build` (full commit SHA). `/opt/careeros/releases.log` records each release and the one before it |

### Why a separate instance

Measured on 16 December 2026, read-only, on TraceLens's 2 GB `small_3_2` instance:
- 1.15 GB available at idle.
- The TraceLens app container is limited to 1.5 GB, and its documented peak is 1.15 GB.
- TraceLens's Caddy owns ports 80 and 443 on the only IP address.

Co-hosting would mean editing TraceLens's routing and sharing its memory headroom at peak. A separate US$7 instance avoids both.

### Measured CareerOS footprint (Docker on the Mac, `linux/amd64`)

| Situation | Memory |
|---|---|
| Live workflow (about 15 Gemini requests) | About 190 MiB |
| 16 concurrent 7 MB uploads plus 20 extractions | Peak 210 MiB (cgroup `memory.peak`) |

The container limit is 512 MiB, and the container was never killed for memory or restarted. On a 1 GB instance, Ubuntu, Docker, Caddy (about 15 MiB) and CareerOS leave reasonable headroom, and there is a 2 GB swap file as a safety net.

## Cost

AWS prices are in US dollars. AWS adds 10% GST for Australian accounts; this assumption matches TraceLens's US$12 plan costing about A$20–21. Conversions use about A$1.53 per US$1.

| Item | Monthly |
|---|---|
| Lightsail `micro_3_2` (includes public IPv4 and 1 TB transfer) | US$7.00 + GST ≈ **A$11.80** |
| Static IP (free while attached), snapshots (none) | A$0 |
| TraceLens (existing) | ≈ A$20–21 |
| **Hosting total** | **≈ A$32–33** |

**Gemini (billed separately by Google):**
- Prices from Google's pricing page, December 2026:
  - `gemini-3.5-flash-lite`: US$0.30 per million input tokens and US$2.50 per million output tokens.
  - `gemini-embedding-2`: US$0.20 per million text tokens.
  - Both models also have a free tier, on which Google may use submitted content to improve its products.
- With `AI_DAILY_REQUEST_LIMIT=100`, the estimated worst case is about US$0.50 a day (about A$25 a month), and only if the limit is reached every day. This assumes about US$0.005 per request, an estimate rather than a measurement. A complete candidate workflow uses about 15–25 requests.
- **The request limit is not a monetary cap.** Google bills per token. Any budget alert must be set in Google Cloud Billing or AI Studio for the key's project.

## AI usage controls

Every Gemini request, including embeddings and retries, passes through `src/server/aiGuard.ts`. Settings are in `/opt/careeros/app.env`.

| Control | Setting (production value) | Survives restart? |
|---|---|---|
| Kill switch | `AI_ENABLED=false`; the deterministic features keep working | Yes |
| Daily limit for the whole demo | `AI_DAILY_REQUEST_LIMIT=100` | Yes: stored in the `careeros_state` volume |
| Per-browser hourly limit | `AI_SESSION_HOURLY_LIMIT=40` | No (in memory) |
| Per-IP hourly limit | `AI_IP_HOURLY_LIMIT=80` | No (in memory) |
| Concurrent calls / queue | `AI_MAX_CONCURRENT=3`, queue of 6 waiting at most 20 s | n/a |
| Timeout per call | `AI_TIMEOUT_MS=45000` | n/a |
| Retries | The guard never retries. Captions and AI design retry at most 3 times, and never after a limit or kill-switch rejection | n/a |
| New sessions per IP per hour | `NEW_SESSIONS_PER_IP_PER_HOUR=30` | No |

**Client addresses:** Caddy overwrites any client-supplied `X-Forwarded-For`. The app's port is not published, and the app trusts forwarded addresses only from private-network peers (`TRUST_PROXY=uniquelocal`), which means only Caddy. A test with a spoofed header confirms this.

**Emergency stop:** on the instance, run:

```bash
cd /opt/careeros
sed -i 's/^AI_ENABLED=.*/AI_ENABLED=false/' app.env
docker compose up -d careeros
```

This recreates the container, which ends active sessions. Revoking the key in Google AI Studio also stops all spending through that key.

## Sessions, data retention and restarts

What the server keeps:
- Profiles, CVs, agent state and approved evidence text exist **only in the memory of the single app process**. Compose runs exactly one CareerOS container; do not scale it.
- Each browser has a random HttpOnly, Secure, SameSite=Lax cookie. A candidate ID only works from the browser that created it. Any other browser gets the same `410 SESSION_EXPIRED`, so changing an ID reveals nothing.

When data is deleted:
- After 120 minutes without activity, after a container restart, redeploy or reboot, or when the 300-session cap is reached.
- The UI says this on every screen and shows "Start a new profile" after an expiry.

Uploads and logs:
- Uploads are at most 7 MB. They are decoded in memory for one request and never written to disk; the root filesystem is read-only.
- Container logs are capped at 3 × 10 MB per container. They record failures with the model, HTTP status and duration, never candidate text, files or cookies; Caddy's access log removes cookies.

What goes to Google:
- Text and files used by AI features go to Google's Gemini API.
- How Google retains and uses them depends on the key's tier. On the free tier Google may use them to improve its products. The UI says this.

## First-time setup

These steps are run from the repository root on the Mac, with the scoped `tracelens-operator` AWS profile, never root.

1. Provision the instance:
   - `bash deploy/lightsail/provision.sh` shows the plan only.
   - `bash deploy/lightsail/provision.sh --apply` creates `careeros-1`, `careeros-ip` and key pair `careeros-admin`. The private key stays at `~/.ssh/careeros-lightsail`.
   - The firewall opens 80 and 443 publicly, and 22 only from your IP address and Lightsail browser SSH.
   - The launch script `setup-instance.sh` installs Docker Engine and Compose from Docker's repository, plus a 2 GB swap file.
2. Wait for setup to finish: `ssh -i ~/.ssh/careeros-lightsail ubuntu@<ip> 'cloud-init status --wait && docker compose version'`.
3. Build and verify a release: `bash scripts/verify_docker.sh`.
   - It builds the image from a committed tree.
   - It checks it with AI disabled: non-root user, read-only files, direct navigation, cross-browser 410, kill switch, 413 on oversized requests, and no candidate content in logs.
   - It writes `outputs/release/careeros-<tag>.tar.gz` (git-ignored).
4. Ship the release: `bash deploy/lightsail/ship-image.sh <ip>`.
   - It copies the archive, checks the SHA-256 and the image ID on both ends, and installs the configuration files.
   - It installs the watchdog cron job and starts Compose.
   - If the new image doesn't become healthy, it restarts the previous image.
5. Set the key: `bash deploy/lightsail/set-gemini-key.sh <ip>`.
   - It copies `GEMINI_API_KEY` from your local `.env` into `/opt/careeros/app.env` (mode 600) through SSH standard input. The key is never printed or put on a command line.
6. Optional alerting: create a Healthchecks.io check, then run `ssh -t -i ~/.ssh/careeros-lightsail ubuntu@<ip> /opt/careeros/heartbeat.sh set` (it prompts for the URL with input hidden). Test it with `… heartbeat.sh test-fail`.

The instance needs nothing from your Mac after this: Docker restarts both containers on reboot (`restart: unless-stopped`).

## Updating

Commit your changes, then run `bash scripts/verify_docker.sh` and `bash deploy/lightsail/ship-image.sh <ip>`. The previous image stays loaded for rollback, and older CareerOS images are removed.

## Rollback

| Goal | How |
|---|---|
| Return to the previous release | `ssh -i ~/.ssh/careeros-lightsail ubuntu@<ip> /opt/careeros/rollback-remote.sh` |
| Return to a named loaded tag | `… rollback-remote.sh <tag>`; list tags with `docker images careeros` |
| Disable a broken release | `cd /opt/careeros && docker compose stop careeros` (Caddy then returns 502) |
| Disable everything | `cd /opt/careeros && docker compose down` (keeps the certificate volume; never add `-v`) |
| Remove all hosting cost | Delete instance `careeros-1`, release static IP `careeros-ip`, delete key pair `careeros-admin`. Never touch `tracelens-*` resources |

## Health checks and maintenance

| What | How |
|---|---|
| Liveness, build, AI counters, sessions | `curl https://<ip>/api/health` |
| Readiness | `curl https://<ip>/api/ready` (503 when not ready) |
| Watchdog, every 5 minutes | `journalctl -t careeros-healthwatch --since today` |
| Logs | `cd /opt/careeros && docker compose logs --tail 100 careeros` (or `caddy`) |

The watchdog is the same design as TraceLens's:
- It checks the app container's health and public HTTPS with full certificate verification, warns when the certificate has under 48 hours left, and checks disk use.
- It restarts a stopped container at most 3 times in 6 hours.
- It pings the optional Healthchecks.io URL.

Routine maintenance:
- Ubuntu security updates install automatically.
- Run `npm audit` monthly, then commit, verify and ship.
- Check the Google billing page for actual Gemini spend.
- Restarts end all sessions, so restart outside expected demo times.
