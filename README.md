# CareerOS: Multimodal CV Builder

**Live demo:** https://16.178.65.23/careeros/ (not yet deployed: awaiting the shared-hosting decision; a temporary-session demo, use synthetic details) · **Source:** https://github.com/srivishnumahendran/careeros (private)

Team project: see `INTEGRATION_README.md` for teammate contributions and attribution. No licence has been chosen; all rights are reserved by the authors until one is added.

A locally runnable full-stack CV Builder, now with **Project Evidence**, **Interview Practice**, and **CV Review**. For full setup and testing instructions, see [README_CAREEROS.md](README_CAREEROS.md). The original confirmed-profile, retrieval, CV generation and PDF workflow are retained.

## Assessment mapping

The application implements the three assessed concepts directly:

- **RAG:** all nine records in `data/jobs.jsonl` are embedded with `gemini-embedding-2` in live mode and ranked with explicit cosine similarity. The UI shows three unique `document_id` values and source excerpts.
- **Tool-calling agent:** the profile-completion loop uses validated `Action -> Tool -> Observation -> State Update` events, registered `profile_tool` and `job_retrieval_tool`, and a 12-step limit. Controller fallbacks are labelled rather than presented as model-selected actions.
- **Vibe Coding:** `docs/PROMPT_RECORD.md` preserves the available AI Studio prompt history. `docs/BUILD_CHANGE_LOG.md` records genuine implementation problems, decisions and verification methods without inventing missing prompts.

## Core features

- Natural-language introduction and structured Gemini extraction.
- Seven profile categories: contact details, education, skills, experience, projects, achievements and job goal.
- Explicit distinction between `unknown`, `provided` and user-confirmed absence.
- Server-generated user turns, fact IDs and provenance links.
- Multi-user in-memory isolation and immutable confirmed-profile snapshots.
- SHA-256 `profile_hash` used to verify reuse across target jobs.
- Multi-turn follow-up agent with visible Action/Observation trace.
- Embedding RAG over exactly nine supplied jobs with cosine similarity.
- Separate matched skills and missing requirements, each grounded in selected-job evidence.
- Structured CV generation using only confirmed profile evidence.
- Editable summary, bullets, section headings, section order and optional sections/items.
- Claim-level deterministic and semantic grounding checks retained for testing/evaluation evidence.
- Direct candidate-facing A4 PDF export after CV generation, with server-side schema/user/profile-hash integrity checks.

## Architecture

See `docs/architecture.svg`, `docs/architecture.mmd`, and `docs/ARCHITECTURE.md`.

## Project structure

```text
src/
  components/        React workflow and evidence/debug views
  server/            Express API and environment configuration
  services/          profile, agent, extraction, RAG, CV, validation, PDF
  agent-tools/       registered profile_tool and job_retrieval_tool
  prompts/           static system prompts kept separate from user/job data
  types/             strict Zod/TypeScript contracts
data/                 supplied immutable JSONL data + embedding cache
tests/                deterministic unit/regression tests
tests/fixtures/       synthetic evaluation inputs
tests/results/        end-to-end evaluation outputs after `npm run evaluate`
evaluation/           pre-registered predictions and evaluation artifacts
samples/              three designated final sample CV PDFs + manifest
docs/                 architecture, Prompt Record, change log and audit
scripts/              controlled extraction and formal evaluation runners
```

## Requirements

- Node.js 20+ (Node 24 is used in CI and production)
- npm 10+
- Gemini API key for live extraction, model-selected Actions, embeddings, AI CV phrasing and semantic claim validation

## Environment

Copy the placeholder configuration:

```bash
cp .env.example .env
```

Then edit `.env` locally:

```dotenv
GEMINI_API_KEY=your_real_key_here
GEMINI_GENERATION_MODEL=gemini-3.5-flash-lite
GEMINI_EMBEDDING_MODEL=gemini-embedding-2
```

`.env` is ignored by Git and must not be submitted.

## Install and run in VS Code

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

Open the local URL printed by the server (default `http://localhost:3000`).

## Full user workflow

1. Start New Candidate.
2. Enter a natural-language introduction.
3. Review, add, remove or correct extracted facts.
4. Accept current facts.
5. Answer agent follow-up questions if deterministic completeness reports missing categories.
6. Confirm and lock the complete profile.
7. Find relevant jobs and inspect the top three IDs, similarity scores and source excerpts.
8. Select a job and compare matched skills with missing requirements.
9. Generate a tailored CV.
10. Edit supported CV content or reorder/remove sections.
11. Export the generated or edited CV directly as a PDF.
12. Return to the job results and create another CV from the same `profile_hash`.
13. Start another candidate to demonstrate cross-user separation.

## Testing

Deterministic tests make no live network calls. `tests/setup/offline-env.ts` blanks `GEMINI_API_KEY` even when `.env` exists, unless you set `LIVE_AI_TESTS=1`. The GitHub Actions workflow runs typecheck, tests and build with no secrets.

```bash
npm test
```

The tests cover dataset integrity, profile state/provenance, extraction contracts, agent Actions/tools/Observations, RAG logic, cross-user isolation, CV grounding and PDF behaviour.

## Formal evaluation

Run with a real Gemini key for the final assessment evidence:

```bash
npm run evaluate
```

The runner enters every synthetic test user through the production introduction/review/agent pipeline rather than directly inserting the reference profile. It writes:

- `tests/results/end_to_end_results.json`
- `tests/results/end_to_end_results.md`

When no API key is configured, live-dependent checks are explicitly labelled `NOT_VERIFIED` / `offline_test_fallback` and are not presented as Gemini results.

The pre-run manual expectations are stored in `evaluation/predictions.json` and contain no similarity scores or observed retrieval values.

## RAG behaviour

`data/jobs.jsonl` contains nine records. In live mode the embedding service uses `gemini-embedding-2`; the existing cache contains 3072-dimensional vectors returned by that model. Retrieval embeds the confirmed-profile query, computes cosine similarity in application code and returns exactly three unique jobs. Supporting excerpts are checked as source-description substrings.

## CV evidence safeguards

Candidate claims may come only from the locked `ConfirmedProfile`. Job descriptions may influence relevance, order and emphasis but cannot create candidate facts. Missing requirements remain separate from candidate skills.

Grounding utilities remain available for automated tests and evaluation evidence. The normal user workflow does not block PDF export on a semantic audit; the PDF endpoint still validates the CV schema, user identity and confirmed-profile hash. The design is intended to reduce unsupported claims; it does not claim that any AI system can guarantee zero hallucinations.

## PDF samples

`samples/sample_manifest.json` identifies the three designated submission samples:

- two target jobs from the same Liam Patel confirmed profile;
- one target job from Ethan Nguyen.

Internal fact IDs and provenance are intentionally excluded from candidate-facing PDFs. Provenance remains available in the application evidence/debug view.

## Privacy and responsible use

- Candidate text is sent only to the server-side Gemini calls required for the active operation.
- API keys are server-side environment secrets.
- Sessions exist only in server memory. Each one is tied to the browser that created it by an HttpOnly cookie, so another browser cannot open it by changing the user ID.
- Sessions are deleted after 2 hours without activity or when the server restarts. There are no accounts, no database and no durable profiles.
- Text and files used by AI features are sent to Google's Gemini API. How Google retains that data depends on Google's terms for the API key's tier; this project makes no promise about it.
- Uploads are processed in memory and not written to disk. Logs contain no candidate content.
- The public demo limits AI calls (kill switch, daily, hourly and concurrency limits, and timeouts). These limits count requests; they are not a monetary cap. See `docs/DEPLOYMENT.md`.
- Job requirements are never promoted to candidate facts.
- The project uses synthetic evaluation profiles. Real users should review all extracted and generated content before use.

## Known limitations

- In-memory state resets when the server restarts. The demo must run as a single instance.
- Live outputs can vary with the configured Gemini model and quota availability.
- Live semantic audit outputs can vary with model availability; these audits are evaluation/testing evidence rather than a PDF-export gate.
- Semantic similarity can retrieve reasonable but unexpected roles; evaluation records misses rather than rewriting predictions.
- The app is an educational CV-assistance system, not an employment decision system.
