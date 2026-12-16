# Evaluation

`predictions.json` contains manual expectations recorded before the formal retrieval comparison and intentionally contains no similarity scores. `retrieval_results.*` preserves the prior live Gemini-embedding retrieval result comparison. `npm run evaluate` regenerates production-style end-to-end results in `tests/results/`. Prompt comparison, two-CV and cross-user artifacts are stored here. Live-dependent results must never be represented as PASS when no Gemini key was available.
