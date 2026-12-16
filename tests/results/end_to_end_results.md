# End-to-End Evaluation Results

Generated: 2026-09-07T14:01:11.248Z

The harness enters each user through the production introduction/review/agent workflow. Live-dependent checks are marked explicitly.

| Profile | Mode | Follow-ups | Complete | Expected job in top 3 | Retrieval backend | CV deterministic audit | Semantic audit | PDF |
|---|---|---:|---|---|---|---|---|---|
| Maya Chen | live_gemini | 0 | PASS | MISS | gemini_embedding | PASS | PASS | PASS |
| Liam Patel | live_gemini | 0 | PASS | MISS | gemini_embedding | PASS | PASS | PASS |
| Sofia Williams | live_gemini | 2 | PASS | PASS | gemini_embedding | PASS | PASS | PASS |
| Noah Ibrahim | live_gemini | 1 | PASS | PASS | gemini_embedding | PASS | PASS | PASS |
| Ethan Nguyen | live_gemini | 0 | PASS | PASS | gemini_embedding | PASS | PASS | PASS |
| Aria Gomez | live_gemini | 0 | PASS | PASS | gemini_embedding | PASS | PASS | PASS |

## Agent evidence

- **Maya Chen:** profile_tool observations=0; job_retrieval_tool trace selection_source=model.
- **Liam Patel:** profile_tool observations=0; job_retrieval_tool trace selection_source=controller_fallback.
- **Sofia Williams:** profile_tool observations=2; job_retrieval_tool trace selection_source=controller_fallback.
- **Noah Ibrahim:** profile_tool observations=1; job_retrieval_tool trace selection_source=controller_fallback.
- **Ethan Nguyen:** profile_tool observations=0; job_retrieval_tool trace selection_source=controller_fallback.
- **Aria Gomez:** profile_tool observations=0; job_retrieval_tool trace selection_source=controller_fallback.