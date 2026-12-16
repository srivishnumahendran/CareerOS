# Architecture and Data Flow

The application is a React/TypeScript frontend backed by a Node/Express server. Candidate evidence, job evidence and generated CV content are kept separate so job requirements can influence emphasis without becoming candidate facts.

```mermaid
flowchart TD
  UI[React UI] --> API[Node/Express API]
  API --> TURN[User Turns]
  TURN --> EXT[Gemini Extraction + deterministic evidence recovery]
  EXT --> DRAFT[Profile Draft]
  DRAFT --> COMP[Deterministic Completeness]
  COMP --> AG[Agent Action Loop]
  AG --> PT[profile_tool]
  PT --> OBS[Observation / State Update]
  OBS --> AG
  AG --> CONF[Confirmed Profile + SHA-256 profile_hash]
  CONF --> JRT[job_retrieval_tool]
  JRT --> EMB[gemini-embedding-2]
  JOBS[(data/jobs.jsonl: 9 jobs)] --> EMB
  EMB --> COS[Cosine Similarity]
  COS --> TOP[Top 3 Unique Jobs + Source Excerpts]
  CONF --> MATCH[Matched Skills / Missing Requirements]
  TOP --> MATCH
  CONF --> CV[Evidence-constrained CV Generator]
  TOP --> CV
  CV --> EDIT[Editable CV]
  EDIT --> PDF[Direct Candidate PDF Export]
  CV -. evaluation / regression checks .-> AUD[Grounding Audit]
  EDIT -. optional audit evidence .-> AUD
  CONF -. same profile_hash, new target job .-> CV
  API -. isolated user_id sessions .-> OTHER[Other User]
```

## Key implementation decisions

- **Profile state:** isolated in-memory sessions keyed by a server-generated `user_id`.
- **Provenance:** every candidate fact points to one or more server-generated `UserTurn` IDs.
- **Extraction:** Gemini proposes structured facts; deterministic evidence recovery preserves explicitly stated facts when the model omits them.
- **Completeness:** deterministic; the model cannot declare a profile complete.
- **Agent:** strict `tool_call`, `ask_user`, `final_answer` Action union. Model-selected Actions are labelled `model`; safe controller fallback is labelled `controller_fallback`.
- **RAG:** all nine supplied jobs are embedded and ranked with explicit cosine similarity. Top-three results expose unique `document_id` values and source excerpts.
- **Grounding:** candidate evidence comes only from the confirmed profile; job evidence affects relevance and emphasis but cannot create candidate facts.
- **CV editing:** editing or retargeting a CV does not mutate the confirmed profile or its SHA-256 `profile_hash`.
- **PDF:** once a CV is generated, the candidate-facing PDF can be exported directly. Server-side schema, user and profile-hash integrity checks still apply. Internal fact IDs and provenance are not printed in candidate-facing PDFs.
- **Audit:** factuality/grounding audit utilities remain available for regression testing and evaluation evidence, but are not a blocking step in the user PDF workflow.
