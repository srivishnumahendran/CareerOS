# Verification status

## Completed in the authoring environment

- The latest uploaded Assignment 1 source was extracted without modifying its original data, samples or existing test suite.
- All new TypeScript and TSX files were checked with the TypeScript parser, with no syntax diagnostics.
- Source and test files were checked for broken relative import paths; none were found.
- The new routes use the original candidate session, confirmed profile, CV schema and PDF export functions.
- New deterministic tests are included in `tests/careerTools.test.ts` for file format checks, user scoping and approval restrictions.

## Not independently verified here

This environment could not reach the npm registry, so npm dependencies could not be installed. As a result, a complete `npm run typecheck`, `npm test`, `npm run build` and browser end-to-end run could not be completed in this environment. A live Gemini API key was not provided, so real image, PDF and audio inference responses were not tested.

The project is intended to run after `npm ci` and configuration of `.env`, but no one should claim the live workflows are verified until these checks are run on the target machine. If a check fails, capture its actual error and fix it rather than representing the check as passed.

See `README_CAREEROS.md` for the exact commands and `evaluation/a3/EVALUATION_PLAN.md` for the live evaluation cases.

## Local verification of the integrated version — 16 December 2026

Run on macOS (Node v24.20.0, npm 11.19.0) against this exact integrated folder. Results below are from this run, not copied from earlier documents.

- `npm ci`: succeeded (238 packages; npm reported 9 audit advisories, not addressed in this milestone).
- `npm run typecheck`: PASS (no errors).
- `npm test`: PASS, 145/145 before the fix below; 146/146 after adding one regression test.
- `npm run build`: PASS (Vite chunk-size warning only). `NODE_ENV=production npm start` served the built UI and API.
- One fix was made (see `docs/BUILD_CHANGE_LOG.md`, last row): "no other/more X" follow-up answers were saved as facts and printed in PDFs.

Candidate workflow (driven through the same HTTP API calls the UI makes, two separate candidates, **no Gemini key — deterministic fallbacks only**): profile start → introduction extraction → review correction → accept review → agent follow-up turns → confirmation/lock → job retrieval (3 unique jobs, offline embedding backend) → job analysis → tailored CV → edited CV → PDF export → second job with unchanged profile hash → tampered-hash rejection → cross-candidate isolation. All passed.

Visual Profile: rule-based design and Modern/Classic/Creative one-page PDFs generated and inspected. Interview Practice question generation and media-format validation passed.

**Still NOT verified (needs a `GEMINI_API_KEY` in local `.env`):** any live Gemini call — model extraction, Gemini embeddings, AI job analysis, AI CV wording and semantic claim checks, AI Profile Designer, evidence captions, Project Evidence image/PDF analysis and approval into the CV evidence section, Interview Practice audio evaluation, and CV Review. Those three Career Tools endpoints currently return HTTP 502 "GEMINI_API_KEY ... missing" without a key. Browser click-through of the UI was not performed in this run.
