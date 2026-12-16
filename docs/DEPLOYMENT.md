# Deployment, operation and rollback

This guide covers the public demo of CareerOS. It runs as one Node.js process behind Caddy on its own Amazon Lightsail instance. It is a **temporary-session demo**: there are no accounts and no database, and the server keeps no profiles permanently.

## Current deployment

| Item | Value |
|---|---|
| Status | Not yet provisioned (waiting for the hosting spending decision) |
| Region | ap-southeast-2 (Sydney) |
| Instance | Planned: new Lightsail instance `careeros-1`, Ubuntu 24.04 LTS, bundle `micro_3_2` (1 GB RAM, 2 vCPU burst, 40 GB disk, 1 TB transfer) |
| Static IP | Planned: new `careeros-ip` |
| URL | `https://<static-ip>/` (a Let's Encrypt IP certificate; no domain is needed) |
| Deployed build | Shown by `GET /api/health` → `build` (`<commit>-<UTC time>`) |

The demo does **not** share the TraceLens instance (`tracelens-1`). Nothing in this guide touches that instance, its static IP, its Caddy configuration or its ports.

## Hosting cost and AI billing

- **Lightsail `micro_3_2`:** US$7.00 per month, which includes the public IPv4 address and 1 TB of transfer. A static IP is free while it is attached to an instance.
  - At about A$1.52 per US$1 this is roughly **A$10.60 per month**, before any foreign-transaction fee from your card.
  - With TraceLens (about A$20–21 per month), the combined total is roughly **A$31–32 of the A$50 monthly budget**.
- **Not included:** snapshots (none are planned) and transfer over 1 TB.
- **Gemini API:** billed separately by Google per token, according to the tier and billing settings of the API key. That tier has not been confirmed for this key: during testing the API once returned `429 RESOURCE_EXHAUSTED`.
  - The request limits below restrict how many calls the demo makes. **They are not a monetary cap.** Any spending limit or alert has to be set in Google AI Studio or Google Cloud billing.

## AI usage controls

Every Gemini request, including embeddings and retries, passes through `src/server/aiGuard.ts`. All of these are set in `/etc/careeros/careeros.env`.

| Control | Variable (default) | Survives restart? |
|---|---|---|
| Kill switch | `AI_ENABLED=false` turns off every AI feature; the deterministic features keep working | Yes (it is configuration) |
| Daily limit for the whole demo | `AI_DAILY_REQUEST_LIMIT` (400) | Yes: the count is stored in `/var/lib/careeros/ai-usage.json` |
| Per-browser hourly limit | `AI_SESSION_HOURLY_LIMIT` (60) | No: in memory, reset on restart |
| Per-IP hourly limit | `AI_IP_HOURLY_LIMIT` (120) | No: in memory, reset on restart |
| Concurrent calls / queue | `AI_MAX_CONCURRENT` (3), `AI_MAX_QUEUE` (6), `AI_QUEUE_WAIT_MS` (20000) | n/a |
| Timeout per call | `AI_TIMEOUT_MS` (45000) | n/a |
| Retries | The guard never retries. Evidence captions and AI design retry at most 3 times, and never after a limit or kill-switch rejection | n/a |
| New sessions per IP per hour | `NEW_SESSIONS_PER_IP_PER_HOUR` (30) | No |
| API requests per IP | `API_RATE_LIMIT_PER_5_MIN` (300) | No |

**Client addresses:** Caddy replaces any client-supplied `X-Forwarded-For` header. The app trusts only the loopback proxy (`TRUST_PROXY=loopback`), so a client cannot fake its IP address to avoid the per-IP limits.

**Emergency stop:**

```bash
sudo sed -i 's/^AI_ENABLED=.*/AI_ENABLED=false/' /etc/careeros/careeros.env
sudo systemctl restart careeros
```

You can also revoke the API key in Google AI Studio, which stops all spending through that key.

## Sessions, data retention and restarts

What the server keeps:
- Profiles, CVs, agent state and approved evidence text are kept **only in the Node.js process memory**.
- Each browser gets a random HttpOnly cookie (`careeros_sid`). Candidate IDs belong to the browser that created them. Any other browser receives the same `410 SESSION_EXPIRED` response whether the ID exists or not, so changing the ID in a URL reveals nothing.

When data is deleted:
- A session is deleted after `SESSION_TTL_MINUTES` (120) without activity, or when the server restarts. Deleted sessions cannot be recovered.
- At most `MAX_ACTIVE_SESSIONS` (300) sessions exist at once.
- The UI says all of this on every screen and asks people to use synthetic details. After an expiry or restart it shows "Start a new profile".

Uploads:
- Uploaded images, PDFs and audio are at most 7 MB and are decoded in memory for the single request; they are not written to disk.
- Only the approved analysis text is kept, in the session.

Logs:
- Application logs contain request failures with the model name, HTTP status and duration. They do not contain candidate text or file contents.
- Caddy's access log removes cookies and is limited to 3 × 10 MB.
- journald keeps at most 200 MB of logs for at most 14 days.

What goes to Google:
- Text and files sent to AI features are sent to Google's Gemini API.
- How Google retains or uses that data depends on Google's terms for the key's tier. **This project makes no promise about provider retention.**

## First-time setup

These steps need the scoped `tracelens-operator` IAM profile, **not** the root profile.

1. Create a key pair and the instance:

   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/careeros_lightsail -N "" -C careeros-deploy
   aws --profile tracelens-operator --region ap-southeast-2 lightsail import-key-pair \
     --key-pair-name careeros-key --public-key-base64 "$(base64 < ~/.ssh/careeros_lightsail.pub)"
   aws --profile tracelens-operator --region ap-southeast-2 lightsail create-instances \
     --instance-names careeros-1 --availability-zone ap-southeast-2a \
     --blueprint-id ubuntu_24_04 --bundle-id micro_3_2 --key-pair-name careeros-key \
     --tags key=project,value=careeros
   aws --profile tracelens-operator --region ap-southeast-2 lightsail allocate-static-ip --static-ip-name careeros-ip
   aws --profile tracelens-operator --region ap-southeast-2 lightsail attach-static-ip --static-ip-name careeros-ip --instance-name careeros-1
   ```

2. Set the firewall:
   - Open ports 80 and 443 to everyone. Let's Encrypt needs port 80 or 443 to validate the certificate.
   - Restrict SSH on port 22 to the operator's current IP address.

   ```bash
   aws --profile tracelens-operator --region ap-southeast-2 lightsail put-instance-public-ports --instance-name careeros-1 \
     --port-infos fromPort=80,toPort=80,protocol=tcp fromPort=443,toPort=443,protocol=tcp \
                  "fromPort=22,toPort=22,protocol=tcp,cidrs=<your-ip>/32"
   ```

3. Install Node.js 24 (checksum-verified), Caddy, the service account, swap, journald limits and the systemd unit:

   ```bash
   scp -i ~/.ssh/careeros_lightsail -r deploy ubuntu@<ip>:/tmp/careeros-deploy
   ssh -i ~/.ssh/careeros_lightsail ubuntu@<ip> sudo bash /tmp/careeros-deploy/server-setup.sh <ip>
   ```

4. Create the secrets file on the server. It is owned by root with mode 600. It is never committed to Git and never included in the browser bundle.

   ```bash
   ssh -i ~/.ssh/careeros_lightsail ubuntu@<ip>
   sudo install -m 600 /dev/null /etc/careeros/careeros.env
   sudo nano /etc/careeros/careeros.env
   ```

   Contents:

   ```dotenv
   GEMINI_API_KEY=...
   GEMINI_GENERATION_MODEL=gemini-3.5-flash-lite
   GEMINI_EMBEDDING_MODEL=gemini-embedding-2
   GEMINI_MULTIMODAL_MODEL=gemini-3.5-flash-lite
   AI_ENABLED=true
   AI_DAILY_REQUEST_LIMIT=400
   ```

   One way to copy the local key without displaying it is to send `grep '^GEMINI_API_KEY=' .env` through SSH into `sudo tee -a`.

5. Deploy from the repository root on a clean, committed working tree:

   ```bash
   deploy/deploy.sh <ip>
   ```

## Deploying a new version

`deploy/deploy.sh <ip>` does the following:

1. Exports the committed `HEAD` and builds it locally with `npm ci` and `npm run build`.
2. Copies only `dist`, `data`, `evaluation`, `package.json` and `package-lock.json` to `/opt/careeros/releases/<build-id>`.
3. Runs `npm ci --omit=dev` on the server.
4. Switches the `/opt/careeros/current` symlink to the new release and restarts the service.
5. Waits up to 30 seconds for `/api/ready`.
   - If the new release is not ready, it **switches back to the previous release automatically**.
   - It keeps the three newest releases.

The server never builds from uncommitted files, and it does not depend on your Mac or Docker staying on.

## Rollback

```bash
deploy/rollback.sh <ip>               # to the previous release
deploy/rollback.sh <ip> <release-id>  # to a named release (ls /opt/careeros/releases)
```

To take the demo offline completely, run `sudo systemctl stop careeros`. Caddy will then return 502 errors.

To remove all hosting cost:
1. Delete the instance `careeros-1`.
2. Release the static IP `careeros-ip`.
3. Delete the key pair `careeros-key`.

Do not touch any `tracelens-*` resource.

## Health checks and maintenance

| Check | Command |
|---|---|
| Liveness, build, AI counters and session counts | `curl https://<ip>/api/health` |
| Readiness (jobs loaded) | `curl https://<ip>/api/ready` |
| Service logs | `sudo journalctl -u careeros -n 100` |
| Caddy and certificate | `sudo journalctl -u caddy -n 100` |
| Usage today | `ai.requestsToday` in `/api/health`, or `/var/lib/careeros/ai-usage.json` |

Maintenance:
- **Operating system updates:** `unattended-upgrades` installs security updates.
- **Certificate:** Caddy renews the short-lived IP certificate automatically.
- **Dependencies:** run `npm audit` and `npm outdated` monthly, then commit and redeploy.
- **Restarts:** a restart (deploy, rollback, reboot or crash) deletes every active session. Restart outside expected demo times.
