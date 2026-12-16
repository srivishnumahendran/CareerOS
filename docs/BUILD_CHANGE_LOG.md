# Build Change Log

This log records genuine implementation problems observed during the staged coding-agent workflow. It supplements the Prompt Record; it does not invent missing historical prompts.

| Goal | Observed problem | Change / decision | Verification method |
|---|---|---|---|
| Establish data model | Initial scaffold invented job fields before inspecting `jobs.jsonl`. | Replaced assumptions with the actual seven-field strict `JobRecord` model. | Dataset loader/schema tests. |
| Stable embedding configuration | Preview embedding model was initially selected. | Standardised `gemini-embedding-2`. | Configuration and source scan. |
| Source integrity | “Strict” Zod schema initially did not reject extra keys. | Added strict-object behaviour and unknown-field regression fixture. | Job data tests. |
| Profile semantics | Empty arrays could be confused with explicit absence. | Added `unknown`, `provided`, `confirmed_none`. | Profile-state tests. |
| Multi-turn facts | Name/email and job-goal preferences could not be preserved partially. | Added mergeable partial contact/job-goal state and provenance accumulation. | Profile-state regression tests. |
| Contradiction safety | `confirmed_none` could overwrite existing facts. | Reject destructive absence transitions; retain explicit correction path. | Contradiction tests. |
| Coding-agent continuity | AI Studio Build quota interrupted P04. | Preserved checkpoint and continued from exported source rather than restarting. | Build history / repository checkpoints. |
| Partial extraction | Sparse experience/project statements could force invented details. | Made optional experience fields/project descriptions evidence-safe. | Extraction/profile tests. |
| Agent state | Manual smoke test showed stale completeness and repetitive questions. | Canonical profile/completeness refreshed after tool updates; pending turn goes through registered profile tool. | Agent regression tests + manual acceptance checklist. |
| Multi-fact follow-up | One answer could contain several facts/explicit absences. | Store one raw UserTurn and process the whole extraction, applying every compatible item. | Multi-evidence agent test. |
| Agent evidence | Tool use needed explicit Action/Observation provenance. | Added strict Action union, tool registry, trace events and labelled model/controller selection source. | Agent tests / trace UI. |
| Retrieval tool | Job retrieval was previously a direct route call. | Route now executes `job_retrieval_tool` as a validated Action/Observation step. | Retrieval trace + tool tests. |
| RAG evidence | Partial experience could add placeholder “Role/Organisation” text. | Omit absent fields; label Gemini vs offline embedding backend. | RAG query tests. |
| CV hallucination | Prior fallback called current students “graduates” and added generic strengths. | Rebuilt deterministic CV fallback from canonical confirmed facts only; AI phrases are accepted only when evidence checks pass. | CV regression tests / PDF inspection. |
| Factuality | Fact-ID existence alone could launder an unsupported sentence. | Added claim-level deterministic support checks and live Gemini semantic support verification against only referenced facts. | AWS/years/metric regression tests. |
| CV editability | Earlier editor changed only the summary. | Added bullet edits, section headings, move up/down and removal of optional items/sections. | Manual acceptance test + source tests. |
| PDF quality | Earlier PDF had overlapping project/education text and internal Fact IDs. | Switched to stacked wrapped blocks; removed candidate-facing provenance IDs/appendix. | PDF regression checks + visual review. |
| Evaluation integrity | Earlier benchmark output used invalid predictions/exact-order logic and direct profile injection. | Restored manual pre-run expectations and rewrote evaluation to enter users through the introduction/review/agent pipeline; top-3 containment is the main metric. | `npm run evaluate` outputs. |
| Integrated-version verification (16 Dec 2026) | Offline/no-key follow-up answers phrased "I have no **other** achievements to add" (also "no more projects", "no other experience", "no further education") were not recognised as explicit absence, so the contextual fallback stored the sentence as an achievement/project title, which then printed in the tailored CV and Visual Profile PDFs. | `detectConfirmedAbsences` in `src/services/profileExtractionService.ts` now accepts `other/more/further/additional` as qualifiers for each eligible category. Absence is still applied only to empty sections, so existing facts cannot be erased. | New regression test in `tests/manualUiRegression.test.ts` (fails before, passes after); full suite 146/146; end-to-end rerun shows `achievements: confirmed_none` and no such text in any exported PDF. |
