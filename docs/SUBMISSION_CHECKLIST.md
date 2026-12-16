# Final Submission Checklist

Use this checklist immediately before creating the final ZIP.

## Required submission contents

- [ ] All application source code is included.
- [ ] `data/jobs.jsonl` is included with all 9 supplied jobs.
- [ ] `data/student_profiles.jsonl` and `data/student_introductions.jsonl` are included for the five supplied test profiles.
- [ ] `README.md` is included.
- [ ] `package.json` and `package-lock.json` are included.
- [ ] `.env.example` is included with placeholder values only.
- [ ] `docs/architecture.mmd` and/or `docs/architecture.svg` are included.
- [ ] `docs/PROMPT_RECORD.md` is included.
- [ ] Five-profile test results are included under `tests/results/`.
- [ ] Pre-retrieval predictions and retrieval comparison are included under `evaluation/`.
- [ ] Prompt comparison artifacts are included.
- [ ] Same-profile two-CV comparison artifacts are included.
- [ ] Cross-user isolation artifacts are included.
- [ ] Three final candidate-facing sample PDFs are included.
- [ ] `samples/sample_manifest.json` records the target `document_id` for all three PDFs.

## Final three sample PDFs

- [ ] `Liam_Patel_graduate_ai_engineer_CV.pdf`
- [ ] `Liam_Patel_agentic_ai_engineer_CV.pdf`
- [ ] `Ethan_Nguyen_agentic_ai_engineer_CV.pdf`
- [ ] Both Liam PDFs use the same confirmed profile hash.
- [ ] Ethan uses a different profile hash.
- [ ] All sample filenames match `samples/sample_manifest.json`.

## Functional checks

- [ ] Complete natural-language profile resolves without unnecessary follow-up.
- [ ] Incomplete profile supports two or more useful follow-up turns.
- [ ] Agent trace shows Action, tool call, Observation and state/completeness update.
- [ ] `profile_tool` is demonstrated.
- [ ] `job_retrieval_tool` is demonstrated.
- [ ] Job retrieval is blocked until profile confirmation.
- [ ] Exactly three unique job results are returned.
- [ ] Every job result shows a unique `document_id`.
- [ ] Every job result shows a supporting source excerpt.
- [ ] Matched skills and missing requirements are separate.
- [ ] Missing job requirements never become candidate profile skills.
- [ ] Generated CV claims remain grounded in confirmed facts.
- [ ] Editing a CV does not change the confirmed profile hash.
- [ ] Changing target job does not change the confirmed profile.
- [ ] Starting another user does not leak prior-user information.
- [ ] PDF export is available after CV generation and editing.
- [ ] Export does **not** require the obsolete semantic-validation gate.
- [ ] PDF header omits placeholder values such as `null` or `unknown`.
- [ ] Candidate-facing PDF contains no Fact IDs, profile hash, source turn IDs, raw JSON or provenance appendix.
- [ ] PDF layout is readable with no clipping or overlap.

## Final automated verification

Verified on 8 September 2026:

- [x] `npm run typecheck` — PASS
- [x] `npm test` — PASS: **114 / 114**
- [x] `npm run build` — PASS
- [x] `npm run dev` — PASS
- [x] Local application reachable at `http://localhost:3000`

## Files/folders to remove before ZIP creation

- [ ] `.env`
- [ ] `node_modules/`
- [ ] `dist/`
- [ ] `.DS_Store`
- [ ] `__MACOSX/`
- [ ] `FINAL_HANDOFF.md` if present
- [ ] `metadata.json` if present
- [ ] `bun.lock` if npm is the only package manager used

Do **not** remove:
- `.env.example`
- `package.json`
- `package-lock.json`
- source code
- supplied data
- tests and required results
- evaluation artifacts
- architecture files
- Prompt Record
- the three sample PDFs

## Secret check

Before submission:

```bash
grep -R "AIza" .   --exclude-dir=node_modules   --exclude-dir=dist   --exclude=".env"
```

Expected: no real Gemini API key appears in submitted files.

## Final result

When every required checkbox above is complete, create the submission ZIP from the cleaned project folder.
