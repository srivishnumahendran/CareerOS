# Local Verification

> **Historical (Assessment 1).** This document records the original assessment procedure and result. The current, re-run results for the integrated version are in `VERIFICATION_STATUS.md`.

This document records the final local verification procedure and the final verified result.

## Prerequisites

- Node.js installed
- npm installed
- Gemini API key available locally
- `.env` created from `.env.example`

Example:

```bash
cp .env.example .env
```

Then add the real API key to the local `.env` file. Never submit that file.

## Install dependencies

```bash
npm install
```

## Static TypeScript verification

Run:

```bash
npm run typecheck
```

### Final result

**PASS** on 8 September 2026. TypeScript completed with no errors.

## Automated test suite

Run:

```bash
npm test
```

### Final result

**PASS** on 8 September 2026:

```text
tests 114
pass 114
fail 0
cancelled 0
skipped 0
todo 0
```

The suite covers profile state, extraction, multi-user isolation, agent behaviour, `profile_tool`, job loading, RAG, `job_retrieval_tool`, job analysis, CV grounding, PDF export, placeholder contact cleanup and manual-regression cases.

## Production build

Run:

```bash
npm run build
```

### Final result

**PASS** on 8 September 2026.

Vite successfully transformed 1681 modules and generated the production frontend. The Node server bundle was also generated successfully with esbuild.

## Local application

Run:

```bash
npm run dev
```

Final verified server output:

```text
[Server] Evidence-Based AI CV Builder running on http://0.0.0.0:3000
```

Open the application in a browser at:

```text
http://localhost:3000
```

## Manual acceptance checks

Confirm the following in the UI:

1. A complete introduction resolves all seven profile categories and requires no unnecessary follow-up.
2. An incomplete profile can complete two or more useful follow-up user turns.
3. Agent trace shows Action → tool → Observation → state/completeness update.
4. `profile_tool` updates confirmed profile state safely.
5. `job_retrieval_tool` is used only after profile confirmation.
6. Retrieval returns exactly three unique `document_id` values and supporting excerpts from the supplied job descriptions.
7. Matched skills and missing requirements appear separately.
8. Missing requirements are never inserted into candidate skills.
9. Generated CV content is grounded in confirmed profile facts.
10. Changing the target job leaves the confirmed profile and profile hash unchanged.
11. Starting another candidate keeps the two users' facts isolated.
12. CV text can be edited in the UI without changing the confirmed profile.
13. PDF export is available directly after CV generation/editing.
14. PDF export is **not** blocked by the removed semantic-validation gate.
15. Final PDF headers omit placeholder contact values such as `null`, `unknown`, `undefined`, `n/a`, `none`, or `not provided`.
16. Candidate PDFs contain no Fact IDs, profile hashes, raw JSON, source-turn IDs or provenance appendix.
17. PDFs are readable and have no clipping or overlapping content.

## Final submission samples

Verify these files exist:

```text
samples/Liam_Patel_graduate_ai_engineer_CV.pdf
samples/Liam_Patel_agentic_ai_engineer_CV.pdf
samples/Ethan_Nguyen_agentic_ai_engineer_CV.pdf
samples/sample_manifest.json
```

The first two samples must use the same Liam confirmed profile hash. Ethan must be a separate user/profile.

## Submission cleanup

The submitted ZIP should not contain local/generated artifacts:

```bash
rm -f .env
rm -rf node_modules dist
find . -name ".DS_Store" -type f -delete
find . -type d -name "__MACOSX" -prune -exec rm -rf {} +
```

Also remove obsolete local-only files such as `FINAL_HANDOFF.md`, `metadata.json`, or `bun.lock` if present and not required by the final npm-based project.

Keep `.env.example`, `package.json`, `package-lock.json`, source code, supplied data, required tests/results, evaluation artifacts, documentation, architecture and the three final PDFs.
