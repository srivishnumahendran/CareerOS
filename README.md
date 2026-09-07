# Evidence-Based AI CV Builder

## Overview
This repository contains the initial scaffold for the "Evidence-Based AI CV Builder" assessment project. The final application will support multiple users, build confirmed profiles through natural-language introductions and follow-up questions, retrieve relevant jobs from a supplied `jobs.jsonl` file using embeddings, generate evidence-grounded tailored CVs, allow interactive CV editing, and export polished, readable and validated PDFs. 

Currently, this repository provides only the foundational project structure, directory layout, server-side runtime, and client landing page scaffold. Future AI profile extraction, RAG retrieval, job matching, CV tailoring, and PDF generation have not yet been implemented.

## Architecture
The project is organized into clear boundaries separating frontend UI, server runtime, prompt templates, backend services, agent tools, shared domain types, test suites, and data assets:

- **Frontend / Client UI (`src/` & `src/components/`)**: React + TypeScript client interface.
- **Server-Side Runtime (`server.ts` & `src/server/`)**: Node.js Express server handling API routing and serving the Vite application. Future Gemini API interactions are kept strictly server-side.
- **Prompts (`src/prompts/`)**: Modular location for future LLM prompts and extraction instructions.
- **Services (`src/services/`)**: Server-side business logic and integration services.
- **Agent Tools (`src/agent-tools/`)**: Definitions and contracts for future agentic tools.
- **Shared / Domain Types (`src/types/`)**: Shared TypeScript domain interfaces and Zod schemas (focused on runtime configuration and health contracts in this scaffold phase).
- **Supplied Data (`data/`)**: Destination folder for assignment inputs (such as `jobs.jsonl`).
- **Automated Tests & Fixtures (`tests/`, `tests/fixtures/`, `tests/results/`)**: Modular testing suite and test artifacts.
- **Evaluation (`evaluation/`)**: Consolidated destination for evaluation datasets, test rubrics, and benchmark outputs.
- **Samples (`samples/`)**: Standardized location for sample generated CVs.
- **Project Documentation (`docs/`)**: Architecture records and `PROMPT_RECORD.md`.

## Requirements
- **Node.js**: v20+ / LTS Node runtime
- **Package Manager**: `npm`
- **Gemini API Key**: Required for future server-side AI features

## Setup
1. Clone or export the repository.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy environment configuration:
   ```bash
   cp .env.example .env
   ```
4. Configure required variables in `.env` (defaults: `GEMINI_GENERATION_MODEL="gemini-3.8-flash"`, `GEMINI_EMBEDDING_MODEL="gemini-embedding-2"`).

## Running Locally
To start the local development server:
```bash
npm run dev
```
The server binds to `http://localhost:3000` by default.

To create a production build:
```bash
npm run build
```

To run the production build:
```bash
npm start
```

## Testing
Test suites are located in the `tests/` directory. Automated tests can be executed via:
```bash
npm test
```

## Evaluation
Evaluation methodology, test rubrics, and benchmark outputs will be catalogued in `evaluation/`.

## PDF Samples
Sample generated CV outputs and export test files will be located in `samples/`.

## Current Status & Capabilities

### IMPLEMENTED:
- **Validated Supplied Job Data Layer**: Ingested and preserved the supplied assessment files in `data/` (`jobs.jsonl`, `student_profiles.jsonl`, `student_introductions.jsonl`, `README.md`) without mutation or artificial field inflation. Built `JobRecordSchema` with `.strict()` validation, verified 9 unique jobs with source order and null preservation, and exposed REST inspection endpoints (`/api/jobs`).
- **Runtime Profile Schemas & State Model (`src/types/profile.ts`)**: Built generic Zod schemas and TypeScript types for `UserTurn`, `FactProvenance`, `ContactDetails`, `Education`, `Skill`, `Experience`, `Project`, `Achievement`, `JobGoal`, `ProfileDraft`, `ConfirmedProfile`, `ProfileCompletenessReport`, and `UserProfileSession`. Explicitly distinguishes `unknown` from `confirmed_none` and never conflates empty arrays with confirmed absence.
- **Multi-User In-Memory Profile Isolation (`src/services/profileService.ts`)**: In-memory isolated user session store (`Map<string, UserProfileSession>`) keyed by server-generated `user_id`. Prevents cross-user data leakage and enforces that turns and facts belong to the calling user's session.
- **Deterministic Completeness Logic**: Pure programmatic completeness evaluation (`calculateProfileCompleteness`) validating all seven mandatory profile categories without LLM involvement. Returns structured category reports and descriptive reasons for any unresolved sections.
- **Full Turn & Fact Provenance**: Server-generated unique identifiers (`turn_id`, `fact_id`) linking every candidate fact back to one or more user turns.
- **Profile Confirmation, Locking & Canonical SHA-256 Hash**: `confirmProfile` locks the profile against subsequent mutations and computes a deterministic SHA-256 `profile_hash` over canonical factual content (excluding volatile timestamps such as `confirmed_at`). Deep-freezes snapshots to prevent external mutation.
- **Comprehensive Automated Test Suite (`tests/`)**: 40 automated tests across `tests/jobData.test.ts`, `tests/profileState.test.ts`, and `tests/scaffold.test.ts` validating dataset integrity, profile lifecycle, isolation, provenance, completeness, and immutability.
- **Architecture Documentation**: Documented dataset structure in `docs/DATASET_NOTES.md` and profile domain model in `docs/PROFILE_MODEL.md`.

### NOT YET IMPLEMENTED:
- **Gemini Extraction**: Natural-language profile extraction and prompt-based parsing are not yet implemented.
- **User-Facing Profile Intake/Review**: Users cannot yet interactively complete or review their profile through the UI.
- **Tool-Calling Agent**: Autonomous agent loop, Action/Observation cycles, and the profile agent tool are not yet implemented.
- **Follow-up-Question Generation**: Contextual follow-up interview generation is not yet implemented.
- **Job Embeddings & RAG**: Semantic vector retrieval, embedding generation, and match scoring are not yet implemented.
- **CV Generation**: Factual evidence grounding and tailored CV compilation are not yet implemented.
- **CV Editing**: In-browser CV section editing and refinement are not yet implemented.
- **PDF Export**: PDF document rendering and binary download are not yet implemented.
