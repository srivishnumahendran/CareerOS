# Tool register

What the project depends on, separated into code dependencies (installed from the lockfile) and external accounts or services (which may cost money or hold data).

## External accounts and services

| Service | Used for | Cost | Holds candidate data? | Credential location |
|---|---|---|---|---|
| Google Gemini API (AI Studio key) | Extraction, agent steps, embeddings, job analysis, CV wording, design, evidence, interview and CV review | Per token, depending on the key's tier and billing (not confirmed). Request limits in `docs/DEPLOYMENT.md` are not a monetary cap | Receives submitted text and files; retention depends on Google's terms | `.env` locally; `/etc/careeros/careeros.env` on the server. Never in Git or the browser |
| Amazon Lightsail, ap-southeast-2 (planned `careeros-1`, `micro_3_2`) | Hosting the public demo | US$7/month (about A$10.60), plus any card foreign-transaction fee | Only in process memory while a session lives | Operated with the scoped IAM profile `tracelens-operator`, never root. SSH key `~/.ssh/careeros_lightsail` |
| Let's Encrypt (through Caddy) | HTTPS certificate for the bare IP | Free | No | Managed by Caddy on the server |
| GitHub (destination not yet chosen) | Source hosting and CI (`.github/workflows/ci.yml`) | Free for standard Actions use on public repositories; private repositories have a monthly minute allowance | No: the repository contains only synthetic data | No secrets are used by CI |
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
