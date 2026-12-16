# Services Directory

This directory contains server-side service modules for handling external integrations, AI inference, and domain operations.

## Planned Services
- `gemini.ts`: Server-side wrapper around `@google/genai` with lazy initialization and structured output parsing.
- `profile.service.ts`: Profile management and conversational state service.
- `job.service.ts`: Parser and vector embedding retrieval service for `jobs.jsonl`.
- `cv.service.ts`: Evidence-grounded CV generation and formatting service.
- `pdf.service.ts`: PDF generation service.
