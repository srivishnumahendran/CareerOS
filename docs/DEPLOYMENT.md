# Deployment, operation and rollback

CareerOS is deployed **beside TraceLens on TraceLens's existing Lightsail instance**. It is served at `https://<tracelens-ip>/careeros/` by TraceLens's Caddy, so no new server and no domain are needed.

It is a **temporary-session demo**: there are no accounts and no database, and nothing is kept permanently.

| Item | Value |
|---|---|
| Live demo | https://16.178.65.23/careeros/ (deployed 2026-12-16; see `VERIFICATION_STATUS.md`) |
| TraceLens | https://16.178.65.23/tracelens/ (`/` redirects there temporarily) |
| GitHub | https://github.com/srivishnumahendran/careeros (private) |
| Instance | `tracelens-1`, ap-southeast-2 (Sydney), `small_3_2` (2 GB RAM, 2 vCPU burstable, 60 GB disk), already paid for by TraceLens |
| CareerOS files on the instance | `/opt/careeros`: a separate Compose project with its own `.env`, `app.env`, image, volume and cron job |
| Running build | `GET /careeros/api/health` → `build` (full commit SHA). `/opt/careeros/releases.log` records each release and the one before it |

## Assessment for co-hosting (16 December 2026, read-only on production)

### Memory

No swap is counted.

| Quantity | MiB | Source |
|---|---|---|
| Instance RAM | 1,906 | `/proc/meminfo` |
| Available now (TraceLens idle) | 1,159 | `/proc/meminfo` |
| OS, Docker and system overhead (excluding containers) | ≈ 377 | RAM − available − container usage |
| TraceLens app: real peak since 10 December | 598 | its cgroup `memory.peak` |
| TraceLens app: worst case its own limits allow (4 concurrent 19 MP uploads, in-flight cap 2) | 969 peak; host had **820 available** | TraceLens runbook, production measurement |
| TraceLens Caddy, shared | 28 peak | cgroup |
| CareerOS: live workflow (32 Gemini requests) | 90 peak | cgroup, rehearsal |
| CareerOS: 24 concurrent 7 MB uploads, with the upload gate | 151–153 peak | cgroup, rehearsal (297 MiB before the gate) |
| CareerOS hard limit | 320 | Compose |

- At TraceLens's worst allowed case plus CareerOS's worst measured case, about **667 MiB stays available**.
- Even with CareerOS at its hard limit, 500 MiB stays available.
- TraceLens's own limit (1,536 MiB) is not changed. If memory ever ran short, CareerOS has `oom_score_adj: 500`, so the kernel stops CareerOS before TraceLens.

### Other resources

- **CPU:** CareerOS mostly waits on Gemini and is capped at 0.75 CPU. In rehearsal it used 6.5 CPU-seconds over 4.5 minutes, including the upload burst. TraceLens averaged 2% CPU over 7 days (hourly maximum 27%), with full burst credit.
- **Disk:** 50 GB free. The CareerOS image is 619 MB, and two are kept for rollback.
  - Uploads are never written to disk: they are decoded in memory, the root filesystem is read-only, and `/tmp` is a 32 MB tmpfs.
  - Container logs are capped at 3 × 10 MB.

### Limits on the shared host (`/opt/careeros/app.env`)

| Setting | Value |
|---|---|
| `MAX_CONCURRENT_UPLOADS` | 4: request bodies over 1 MB are read four at a time; others get 429 with "try again in a few seconds" |
| `AI_MAX_CONCURRENT` | 2 |
| `MAX_ACTIVE_SESSIONS` | 150 |
| Container | 320 MiB memory, 0.75 CPU, 200 processes |

### Routing

TraceLens's Caddy owns ports 80 and 443 and has a single site block. CareerOS joins TraceLens's existing Docker network (`tracelens_default`) as `careeros:3000`, and **publishes no port**.

Each app on the server has its own path. The proxy configuration, including CareerOS's route, is in the **TraceLens repository**: `deploy/lightsail/Caddyfile`, with instructions in `deploy/lightsail/RUNBOOK.md`. CareerOS's part is one block:
- `/careeros` gets a 308 redirect to `/careeros/`;
- `/careeros/*` is proxied to CareerOS with its own headers. These allow inline styles and the microphone (for Interview Practice); TraceLens's headers forbid both and apply only to TraceLens's routes.

The CareerOS image is built with `BASE_PATH=/careeros`:
- assets are under `/careeros/assets/` and API calls go to `/careeros/api/...`;
- the session cookie has `Path=/careeros/api`;
- direct navigation to any `/careeros/...` URL serves the app;
- the image serves nothing outside `/careeros`.

### Local rehearsal results (16 December 2026, original layout with TraceLens at `/`)

The rehearsal used TraceLens's production image and production Compose file, plus the patched Caddyfile. The only difference from production was a local certificate instead of Let's Encrypt.

- **TraceLens:** status and headers for 9 URLs plus a POST were **byte-identical** with and without the patch.
- **CareerOS at `/careeros/`:** the redirect, assets, direct navigation, API, cookie path and its own CSP all worked.
- **Browser flows:**
  - desktop, AI off: 23/23 steps;
  - mobile 390 px: 23/23 steps;
  - desktop with live Gemini: 23/23 steps, 32 requests.
  - There were no CSP violations.
- **Rollback rehearsal:** restoring the original Caddyfile made `/careeros/` return TraceLens's 404 while TraceLens stayed up.
- **Caddy restart:** 3 of 100 probes failed, a gap of about 0.3–1 s. A restart is needed because TraceLens's Caddy runs with `admin off`, so it cannot reload.

## Cost

There is **no new hosting cost**: the instance is TraceLens's existing US$12/month plan (about A$20–21 including GST).

Gemini is billed separately by Google per token. Prices from Google's pricing page, December 2026:
- `gemini-3.5-flash-lite`: US$0.30 per million input tokens and US$2.50 per million output tokens;
- `gemini-embedding-2`: US$0.20 per million input tokens.

Both models also have a free tier, on which Google may use submitted content to improve its products. The UI says this.

A full live workflow used **32 requests**, so `AI_DAILY_REQUEST_LIMIT=100` allows about 3 complete workflows a day. The request limits are **not a monetary cap**. Any budget alert must be set in Google Cloud Billing or AI Studio.

## AI usage controls

| Control | Setting | Survives restart? |
|---|---|---|
| Kill switch | `AI_ENABLED=false` | Yes |
| Daily limit for the whole demo | `AI_DAILY_REQUEST_LIMIT=100` | Yes: stored in the `careeros_state` volume |
| Per-browser / per-IP hourly limits | `AI_SESSION_HOURLY_LIMIT=40`, `AI_IP_HOURLY_LIMIT=80` | No (in memory) |
| Concurrency / timeout | `AI_MAX_CONCURRENT=2`, `AI_TIMEOUT_MS=45000` | n/a |
| Retries | The guard never retries. Captions and AI design retry at most 3 times, and never after a limit or kill-switch rejection | n/a |
| New sessions per IP per hour | `NEW_SESSIONS_PER_IP_PER_HOUR=30` | No |

A browser's blank, unused profile is reused on reload, so only real new profiles count against the allowance. A refused request gets HTTP 429 with `code: PROFILE_LIMIT`, `retryAfterSeconds` and `Retry-After`. **Production testing:** keep profile starts from your own network to a handful. Run spoof or limit tests from the instance itself (`curl --connect-to …:443:127.0.0.1:443`), which uses a different source address, so they can't lock out your own browser.

**Client addresses:** Caddy overwrites client-supplied `X-Forwarded-For`, and CareerOS trusts forwarded addresses only from private-network peers. Its port is reachable only on TraceLens's Docker network.

**Emergency stop:** `cd /opt/careeros && sed -i 's/^AI_ENABLED=.*/AI_ENABLED=false/' app.env && docker compose up -d`. This recreates CareerOS only, and ends its sessions.

## Sessions, data retention and restarts

- **Where data lives:** profiles, CVs and approved evidence text exist only in the memory of the single CareerOS process. Do not scale it.
- **Who can see it:** each browser gets an HttpOnly, Secure, SameSite=Lax cookie scoped to `/careeros/api`. Any other browser gets the same `410 SESSION_EXPIRED` for an ID it didn't create.
- **When it is deleted:** after 120 minutes of inactivity, when CareerOS restarts or is redeployed, when the host reboots, or when the 150-session cap is reached. The UI says so and offers "Start a new profile".
- **Uploads:** at most 7 MB, decoded in memory for one request, and never stored.
- **Logs:** they never contain candidate content.
- **Gemini:** content sent to Gemini is retained and used according to Google's terms for the key's tier.
- **Same origin as TraceLens:** both apps share the same origin. The CareerOS cookie is HttpOnly and path-scoped, and neither app stores candidate data in browser storage.

## Deploying (from the repository root on the Mac)

1. Build and verify: `BASE_PATH=/careeros bash scripts/verify_docker.sh`. This runs 15 container checks with AI off and writes `outputs/release/careeros-<sha12>-careeros.tar.gz`.
2. Ship: `bash deploy/shared-tracelens/ship-image.sh 16.178.65.23`.
   - It checks that TraceLens's network exists and that more than 3 GB of disk is free.
   - It copies the archive and checks the SHA-256 and image ID on both ends.
   - It starts `/opt/careeros` and installs the CareerOS-only watchdog.
   - If the release doesn't become healthy, it returns to the previous release. On the first release it stops CareerOS instead.
3. Set the key (first time only): `bash deploy/lightsail/set-gemini-key.sh 16.178.65.23 ~/.ssh/tracelens-lightsail`. The key is read from the local `.env` and sent through SSH standard input, never printed.
4. The route already exists, so a release does not touch the proxy. To change or re-create it, edit the CareerOS block in the TraceLens repository's `deploy/lightsail/Caddyfile`, then run there:

   ```bash
   bash scripts/verify_routing.sh <tracelens-tag> careeros:<careeros-tag>   # rehearse locally
   bash deploy/lightsail/apply-config.sh 16.178.65.23
   ```

   `apply-config.sh` validates the file, backs up the current one, restarts Caddy (a gap of about 1 s), checks both apps over real HTTPS, and restores the backup if a check fails.

**Operating notes:**
- Before `docker compose down` in `/opt/tracelens`, stop CareerOS first (`cd /opt/careeros && docker compose stop`), because it is attached to TraceLens's network. `docker compose up -d` and TraceLens's `ship-image.sh` are unaffected.
- After an instance reboot, Docker restarts all containers (`restart: unless-stopped`). The site does not depend on the Mac.

## Rollback

| Goal | Command |
|---|---|
| Previous CareerOS release | `ssh -i ~/.ssh/tracelens-lightsail ubuntu@16.178.65.23 /opt/careeros/rollback-app.sh` |
| Named CareerOS release | `… rollback-app.sh <tag>`; list tags with `docker images careeros` |
| Disable CareerOS, keep the route (`/careeros/` returns 502) | `… 'cd /opt/careeros && docker compose stop'` |
| Remove the route | In the TraceLens repository, delete the block from `---- CareerOS` to `---- end CareerOS ----` in `deploy/lightsail/Caddyfile` and run `bash deploy/lightsail/apply-config.sh 16.178.65.23`. Then stop CareerOS as above and remove `/etc/cron.d/careeros-healthwatch` |
| Restore the previous proxy configuration | On the instance: `/opt/tracelens/apply-config.sh --rollback /opt/tracelens/backups/<UTC time>` (the paths are in `/opt/tracelens/releases.log`) |
| Remove CareerOS entirely | Remove the route as above, then `cd /opt/careeros && docker compose down -v && docker rmi $(docker images careeros -q)`. TraceLens is untouched |

The earlier `apply-route.sh` and `rollback-route.sh` were removed on 21 December 2026. They restored a Caddyfile that serves TraceLens at `/`, which would have undone its move to `/tracelens/`.

## Health checks and maintenance

| What | How |
|---|---|
| Health, build, AI counters, sessions | `curl https://16.178.65.23/careeros/api/health` |
| Readiness | `curl https://16.178.65.23/careeros/api/ready` (503 when not ready) |
| CareerOS watchdog, every 5 minutes | `journalctl -t careeros-healthwatch --since today` |
| Logs | `cd /opt/careeros && docker compose logs --tail 100` |

The CareerOS watchdog checks only CareerOS:
- its container health, and `/careeros/api/ready` over HTTPS with full certificate validation;
- it restarts the container at most 3 times in 6 hours;
- it never touches Caddy or TraceLens;
- it pings `CAREEROS_HEARTBEAT_URL` in `/opt/careeros/.env` if one is set, using a separate Healthchecks.io check.

TraceLens's own watchdog still owns the certificate and the edge.

**Monthly maintenance:**
- run `npm audit`, then commit, verify and ship;
- check actual Gemini spend in Google's billing page.

Restarts end CareerOS sessions, so restart outside expected demo times.

## Alternative, not used: separate instance

`deploy/lightsail/` contains a tested configuration for running CareerOS on its own US$7/month instance with its own Caddy. It was **not provisioned**; co-hosting was chosen instead.
