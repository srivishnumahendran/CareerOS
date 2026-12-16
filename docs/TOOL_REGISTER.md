# Tool register

What the project depends on, separated into code dependencies (installed from the lockfile) and external accounts or services (which may cost money or hold data).

## External accounts and services

| Service | Used for | Cost | Holds candidate data? | Credential location |
|---|---|---|---|---|
| Google Gemini API (AI Studio key) | Extraction, agent steps, embeddings, job analysis, CV wording, design, evidence, interview and CV review | Per token, depending on the key's tier and billing (not confirmed). Request limits in `docs/DEPLOYMENT.md` are not a monetary cap | Receives submitted text and files; retention depends on Google's terms | `.env` locally; `/etc/careeros/careeros.env` on the server. Never in Git or the browser |
| Amazon Lightsail, ap-southeast-2: existing TraceLens instance `tracelens-1` (`small_3_2`) | Hosting CareerOS at `/careeros/` beside TraceLens | No extra cost: the existing TraceLens plan, US$12/month (about A$20–21 including GST), already paid | Only in process memory while a session lives | Scoped IAM user `tracelens-operator` (never root). SSH key `~/.ssh/tracelens-lightsail` |
| Healthchecks.io (optional; the TraceLens account exists) | Heartbeat alert for the CareerOS watchdog | Free plan | No | A CareerOS check URL is not yet created; it would live in `/opt/careeros/.env` |
| Docker Desktop (local) | Building and verifying images on the Mac | Existing installation; payment status not checked | No | n/a |
| Let's Encrypt (through Caddy) | HTTPS certificate for the bare IP | Free | No | Managed by Caddy on the server |
| GitHub: private repository `srivishnumahendran/careeros` | Source hosting and CI (`.github/workflows/ci.yml`) | Personal account; private repositories use the account's monthly Actions minutes (plan not checked) | No: the repository contains only synthetic data | `gh` CLI signed in through the browser and stored in the macOS keychain. CI uses no secrets |
| TraceLens (separate project) | Not used by CareerOS; recorded only because the A$50/month budget is shared | About A$20–21/month | n/a | n/a |

## Runtime dependencies (`package.json` → `dependencies`)

`@google/genai`, `express`, `dotenv`, `zod`, `jspdf`, `react`, `react-dom`, `lucide-react`, `motion`, `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite`.

`vite` and its plugins are listed as runtime dependencies because `server.ts` imports Vite for development mode. Production serves the built `dist/` folder.

## Development and build dependencies

`typescript`, `tsx`, `esbuild`, `tailwindcss`, `autoprefixer`, `@types/node`, `@types/express`.

## Server software (installed by `deploy/server-setup.sh`)

| Software | Source |
|---|---|
| Ubuntu 24.04 LTS | Lightsail image; security updates through `unattended-upgrades` |
| Node.js v24.20.0 | nodejs.org, SHA-256 verified |
| Caddy | Official apt repository |
| systemd, journald | Ubuntu; journald capped at 200 MB / 14 days |

## Local verification tools (not part of the project)

| Tool | Used for |
|---|---|
| Google Chrome driven by `playwright-core` from a scratch folder | Browser verification |
| macOS `say` | Generated the synthetic interview audio |
| `pypdf` | PDF text inspection |
