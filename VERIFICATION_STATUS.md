# Verification status

The current results are first. Older sections are kept below for the record, labelled historical. Every result here comes from an actual run; none is copied from earlier documents.

## Milestone 2: hardening, live AI, browser and deployment readiness (16 December 2026)

Environment: macOS, Node v24.20.0, npm 11.19.0. Repository commit `0da2308` and later.

### Deterministic checks (run again after the final changes)

- `npm run typecheck`: PASS.
- `npm test`: PASS, **170/170**.
  - The suite now forces `GEMINI_API_KEY=""` through `tests/setup/offline-env.ts`. Before this change it silently made about 19 paid Gemini calls whenever `.env` existed; it now makes none.
  - `LIVE_AI_TESTS=1` opts back in.
- `npm run build`: PASS (Vite chunk-size warning only).
- A **clean clone with no `.env`** ran `npm ci`, typecheck, the tests (170/170) and the build: PASS. The CI workflow (`.github/workflows/ci.yml`) runs the same steps without secrets.

### Dependency audit

`npm audit` reported 9 advisories. They were fixed with a non-forced `npm audit fix` plus `npm update express`. The ranges in `package.json` did not change; only the lockfile did. `npm audit` now reports **0 known vulnerabilities**.

| Package | Fixed version | Type | Reachability before the fix |
|---|---|---|---|
| proxy-addr (critical) | 2.0.8 | runtime (Express) | Reachable once `trust proxy` is enabled, which production now does |
| body-parser, qs | 1.20.9, 6.16.3 | runtime | Every JSON request; reachable |
| zod | 4.6.7 | runtime | Request validation; reachable |
| express | 4.22.3 | runtime | Reachable |
| ws | 8.23.2 | runtime (via @google/genai Live API) | Not used by this app |
| dompurify | 3.5.1 | browser (via jspdf) | Only jspdf `html()` uses it; this app does not call it |
| vite | 6.4.6 | dev server | The dev server bound to 0.0.0.0, so it was exposed on the local network during `npm run dev` |
| semver, source-map-js | 6.3.2, 1.3.0 | build time | Not reachable at runtime |

A clean audit only means there are no **known** advisories. It does not mean the app is secure. Remaining risks:
- The in-memory demo can be restarted, which ends every session.
- The AI limits are request counts, not money.
- Uploaded files are processed by a third-party AI provider.

### Live Gemini checks (synthetic data, bounded: about 25 API requests plus about 17 browser requests)

Models were confirmed with the list-models API:
- `gemini-3.5-flash-lite` for generation and multimodal work.
- `gemini-embedding-2` for embeddings.
- `gemini-3.8-flash` was rejected for multimodal use: one reply took 167 seconds and it repeatedly returned 503 UNAVAILABLE.

The table shows whether each check passed using a model response, as opposed to a fallback.

| Feature | Result |
|---|---|
| Profile extraction | Model response PASS in the first run. In the second run the provider returned 503 and the **deterministic fallback** was used (not counted as a live pass) |
| Agent follow-up questions and confirmation | PASS: 4 model-chosen steps and 3 controller steps |
| Job retrieval embeddings | PASS: the `gemini_embedding` backend was used |
| Job analysis | PASS: AI request made |
| Tailored CV wording | PASS: AI wording accepted (`cv-ai-…`), deterministic grounding audit valid |
| AI Visual Profile design | PASS: `source=model` |
| Project Evidence, image and PDF | PASS: accurate observations. Nothing entered the profile before approval; approved text appeared in the exported CV |
| Evidence captions at PDF export | PASS: produced by the model |
| Interview Practice, audio (17 s synthetic recording made with macOS `say`) | PASS: accurate transcript and feedback |
| CV Review | PASS: scored 4/3/1 with reasons |

Error paths checked:

| Condition | What happened |
|---|---|
| Invalid model | The user saw the plain message; the log showed `404 NOT_FOUND` |
| Kill switch | 503 with no provider call |
| Provider 503 and timeouts | Plain messages |
| Missing key | Covered by tests |

### Real browser (Chrome through Playwright, desktop 1366×900 and mobile 390×844)

The full flow passed in each of these runs:
- Live AI, desktop.
- AI switched off, desktop.
- AI switched off, mobile (23/23 steps).

The flow covered:
- introduction, review correction and evidence before confirmation;
- the agent, confirmation and job matching;
- tailoring, a truthful edit ("no unsupported wording found"), and an unsupported edit (warning, then "Go back and fix" or "Keep my wording and export");
- Visual Profile, with three styles, AI design and PDF download;
- the three Career Tools, with AI-off and error messages;
- navigation back and forth keeping CV edits, and a new candidate showing no previous data.

Downloaded PDFs were inspected. They contain no validation messages, provenance IDs or "verified" wording.

### Defects found and fixed in this milestone

- The Gemini 3.8 multimodal model was too slow and often unavailable.
- The project parser produced a garbled title that spanned several sentences.
- An email address was stored as the phone number.
- The reply "That is everything." was stored as the candidate's name.
- PDF headings overclaimed "Verified Evidence".
- CV edits were lost after visiting Visual Profile or Career Tools.
- The summary read "Completed interned as …", and the lowercase headline and role appeared in the Visual Profile PDF.
- The edit pencils were invisible on touch screens.
- The header and review screens overflowed horizontally on phones.

Details are in `docs/BUILD_CHANGE_LOG.md`.

### Known limitations (not fixed)

- The goal sentence "Seeking <goal>." reads awkwardly for some goals. It is coupled to the grounding audit's exemption for its own generated sentence, so it was left unchanged.
- Live outputs vary with model load. A fallback result is labelled as a fallback, not as a live pass.

### Docker image and shared-host rehearsal (16 December 2026)

**Release checks.** `scripts/verify_docker.sh` builds from a committed tree and checks the container with AI off:
- root build: 11/11 checks;
- `BASE_PATH=/careeros` build: 15/15 checks.

The checks cover:
- no key in the image, a non-root user and read-only application files;
- direct navigation, and assets and cookie scoped to `/careeros`;
- a cross-browser 410, the kill switch returning 503, a 413 for oversized requests, and no candidate content in logs.

**Image built as on the server, without the shared route.** A live browser run passed 23/23 steps with about 15 Gemini requests.

**Shared-host rehearsal.** It used TraceLens's production image and Compose file, plus the patched Caddyfile with a local certificate instead of Let's Encrypt (details in `docs/DEPLOYMENT.md`).
- TraceLens responses were byte-identical with and without the patch.
- CareerOS browser flows at `/careeros/` passed:
  - desktop, AI off: 23/23 steps;
  - mobile: 23/23 steps;
  - desktop, live: 23/23 steps with 32 Gemini requests. Google returned 503 twice; the user saw a plain message and a retry succeeded.
- There were no CSP violations.
- Rolling back the route left TraceLens serving normally.

**Measurements (cgroup peaks):**

| Scenario | CareerOS memory peak |
|---|---|
| Live workflow | 90 MiB |
| 16 concurrent 7 MB uploads, before the upload gate | 297 MiB |
| 24 concurrent 7 MB uploads, with the gate | 151–153 MiB; extras received 429 and there were no 502s |

**Defects found and fixed:**
- `TRUST_PROXY=false` crashed startup.
- `/careeros/` redirected to itself.
- TraceLens's deferred site-wide headers would have blocked the microphone and inline styles under `/careeros`.
- Upload bursts nearly reached the container memory limit.

### GitHub

- Repository: https://github.com/srivishnumahendran/careeros (**private**).
- The `main` branch holds this work. The branch `assessment-1-ai-studio-export` preserves the history of the earlier public repository `evidence-based-ai-cv-builder`, which was left unchanged.
- The CI workflow (typecheck, tests, build and Docker build, with no secrets) passed on the pushed commits. Each run's result is on the repository's Actions page.

### Production (16 December 2026, co-hosted on the TraceLens instance)

| Item | Value |
|---|---|
| Live URL | https://16.178.65.23/careeros/ (Let's Encrypt IP certificate, normal validation) |
| Deployed image | `careeros:a4af7822963c-careeros`, image ID `sha256:99e8f3354550fb74404ee08a615e00ff81f6706c3a42f7509d6c1550e49e3576`, built from commit `a4af7822963c326ffd8e6b2a560a93a9568e4a90` |
| Deployed at | 2026-12-16 08:54:57 UTC; route applied at 08:56 UTC |
| Current image | `careeros:d2c1848d4812-careeros`, image ID `sha256:04cef7e59d464b9e9353ed6b971634ce2d76dd8703dcda91cdeb1db9c9421a13`, from commit `d2c1848`, deployed 09:27 UTC (new-profile allowance fix, below) |
| TraceLens repository | PR #4 merged into `main` as `777d445` after all 4 CI jobs passed. Production Caddyfile SHA-256 `e56e8af4…` matches `main`; the original is kept as `/opt/tracelens/Caddyfile.before-careeros` (`509bf9d3…`) |

**Interruption to TraceLens.** The planned Caddy restart caused 3 failed probes out of 239 at 10 per second, spanning about 0.4 s. The TraceLens app container was not restarted.

**TraceLens checks**, bounded and over public HTTPS:
- before and after the change: page, readiness and asset all 200, and the certificate verified;
- one analysis each time: HTTP 200 in 3.1 s before and 1.05 s after;
- status and headers for 7 URLs were **byte-identical** before and after;
- its watchdog reported OK and heartbeats were sent.

**CareerOS checks:**
- **HTTPS and routing:** `/careeros` gives a 308 redirect to `/careeros/`; the page, assets, direct navigation and health checks work; CareerOS's own CSP and `microphone=(self)` are in place; the cookie is `Path=/careeros/api; HttpOnly; Secure; SameSite=Lax`.
- **Live workflow in a real browser** (desktop, synthetic data): 23/23 steps with 15 Gemini requests. This covered extraction, evidence analysis with approval, tailoring, the edit warning, Visual Profile AI design, CV Review (readability 4/5), Interview Practice audio (an accurate transcript), and PDF export.
- **PDFs:** one page each, selectable text in a sensible order. They contain no IDs, hashes, "verified" wording or warning text; the approved evidence is included; and the only unsupported sentence is the one deliberately kept through "Keep my wording".
- **Microphone:**
  - Policy: production allows the microphone for CareerOS, and TraceLens's denial still works.
  - Recording, automated: in the automated Chrome, microphone requests never resolved, even against a local container with no policy, so live recording could not be checked automatically.
  - Recording, **owner-confirmed (manual, 16 Dec 2026)**: the owner tested the live microphone workflow on the production site and reported that it works. This is the owner's own manual evidence, not an automated check, and no recording or transcript from that test was collected here.
  - Audio evaluation by file upload passed live.
- **Session protection:**
  - Another browser's read, write and evidence requests all got 410, as did a request with no cookie.
  - An unknown ID gets the same message, so the response reveals nothing.
  - Spoofed `X-Forwarded-For` did not bypass the per-IP limit of 30 new sessions an hour.
- **Restart:** an open browser showed the "Start a new profile" banner and sessions were cleared, while the daily AI counter survived the restart.
- **Daily limit:**
  - With the limit temporarily set to the current count + 1, one request was allowed and the next got 429 ("today's AI usage limit … tomorrow (UTC)") with no provider call.
  - A stored counter dated the previous UTC day loads as 0.
  - Afterwards the real count (18) and the limit of 100 were restored.
- **New-profile allowance (fix deployed 09:27 UTC, build `d2c1848`):**
  - Cause of the owner's block: the spoof test above made 32 profile starts from the owner's network at about 09:08 UTC, using up the 30-per-hour allowance. In addition, every page load started a new profile.
  - Keying is per client: while the owner's network was refused, a request from another source address (the instance) was admitted.
  - After deployment, two starts with one cookie returned the same profile, and only one was counted.
  - CareerOS returned 200 with `microphone=(self)`. TraceLens's home page and API health returned 200, and its container was not restarted.
  - The watchdog is still in /etc/cron.d.
  - The daily AI count (18) survived the deployment.
  - Locally in Chrome at 390 px: a limited browser sees the amber notice with its retry time, the typed text is kept, and both buttons are disabled.
- **Resources after deployment:** about 1.1 GB of host RAM available; CareerOS 49 MiB (peak 66 MiB, limit 320); TraceLens 286 MiB (unchanged); disk 14%; no unexpected restarts; both watchdogs OK.

### Production update (21 December 2026)

| Item | Value |
|---|---|
| Current image | `careeros:0c78ce1e22ca-careeros`, image ID `sha256:51a10c893020bb87304eabb7582c8831e543f1dccbdceeafb3cda9d8dddead33`, from commit `0c78ce1`, deployed 04:20 UTC. It adds a favicon; nothing else in the image changed |
| Previous image (rollback) | `careeros:d2c1848d4812-careeros`, still loaded on the instance |
| Proxy | TraceLens moved to `/tracelens/`; `/` redirects there temporarily. CareerOS's URL is unchanged. The proxy is now managed only from the TraceLens repository, so the route scripts here were removed (see `docs/DEPLOYMENT.md`) |

- **Before release:** typecheck, 179/179 tests, and 16/16 container checks (one new, for the favicon).
- **Browser:** the page loads and refreshes in Chrome with no console messages. Before this release it logged a 404 for `/favicon.ico`.
- **Live AI workflow** (API, synthetic candidate, 7 Gemini requests): introduction extraction, profile confirmation, job retrieval with Gemini embeddings (`graduate_ai_engineer` in the top three), job analysis, CV generation (16 of 16 claims grounded in the deterministic audit), profile design, CV review and PDF export all succeeded.
- **Not repeated:** evidence image analysis, interview audio and the microphone. They were last checked on 16 December.
- **Observation, not fixed:** in this run the AI's CV review said the generated CV repeated content under Education and Achievements.

### Completion status

**Complete** (16 December 2026). Every agreed check has passed: automated checks, the live workflow in a real browser, PDF export, session protection, limits, resources and monitoring. The only exception is live microphone recording, which could not be automated; the owner's manual test confirms it works. No further features, deployments or budget alerts are planned under this milestone.

## Historical: authoring environment (superseded by the sections above)

- The latest uploaded Assignment 1 source was extracted without modifying its original data, samples or existing test suite.
- All new TypeScript and TSX files were checked with the TypeScript parser, with no syntax diagnostics.
- Source and test files were checked for broken relative import paths; none were found.
- The new routes use the original candidate session, confirmed profile, CV schema and PDF export functions.
- New deterministic tests are included in `tests/careerTools.test.ts` for file format checks, user scoping and approval restrictions.

## Historical: not verified in the authoring environment (now verified, see above)

This environment could not reach the npm registry, so npm dependencies could not be installed. As a result, a complete `npm run typecheck`, `npm test`, `npm run build` and browser end-to-end run could not be completed in this environment. A live Gemini API key was not provided, so real image, PDF and audio inference responses were not tested.

The project is intended to run after `npm ci` and configuration of `.env`, but no one should claim the live workflows are verified until these checks are run on the target machine. If a check fails, capture its actual error and fix it rather than representing the check as passed.

See `README_CAREEROS.md` for the exact commands and `evaluation/a3/EVALUATION_PLAN.md` for the live evaluation cases.

## Historical: milestone 1 local verification, 16 December 2026 (no API key)

Run on macOS (Node v24.20.0, npm 11.19.0) against this exact integrated folder. Results below are from this run, not copied from earlier documents.

- `npm ci`: succeeded (238 packages; npm reported 9 audit advisories, not addressed in this milestone).
- `npm run typecheck`: PASS (no errors).
- `npm test`: PASS, 145/145 before the fix below; 146/146 after adding one regression test.
- `npm run build`: PASS (Vite chunk-size warning only). `NODE_ENV=production npm start` served the built UI and API.
- One fix was made (see `docs/BUILD_CHANGE_LOG.md`, last row): "no other/more X" follow-up answers were saved as facts and printed in PDFs.

Candidate workflow (driven through the same HTTP API calls the UI makes, two separate candidates, **no Gemini key — deterministic fallbacks only**): profile start → introduction extraction → review correction → accept review → agent follow-up turns → confirmation/lock → job retrieval (3 unique jobs, offline embedding backend) → job analysis → tailored CV → edited CV → PDF export → second job with unchanged profile hash → tampered-hash rejection → cross-candidate isolation. All passed.

Visual Profile: rule-based design and Modern/Classic/Creative one-page PDFs generated and inspected. Interview Practice question generation and media-format validation passed.

**Still NOT verified (needs a `GEMINI_API_KEY` in local `.env`):** any live Gemini call — model extraction, Gemini embeddings, AI job analysis, AI CV wording and semantic claim checks, AI Profile Designer, evidence captions, Project Evidence image/PDF analysis and approval into the CV evidence section, Interview Practice audio evaluation, and CV Review. Those three Career Tools endpoints currently return HTTP 502 "GEMINI_API_KEY ... missing" without a key. Browser click-through of the UI was not performed in this run.
