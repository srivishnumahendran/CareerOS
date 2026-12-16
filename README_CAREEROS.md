# CareerOS: CV Builder with multimodal career tools

This repository extends the submitted Assignment 1 CV Builder. It keeps the original profile, job matching, tailored CV and PDF export workflow and adds three separate tools:

1. **Project Evidence**: analyse a screenshot, image or PDF with Gemini. It returns visible observations, possible skills and clarification questions. The candidate must select the real skills and type any achievement personally before anything is added to an unlocked draft profile.
2. **Interview Practice**: choose a job, answer a profile-aware interview question by recording or uploading audio, and get a transcript and feedback on relevance and answer structure.
3. **CV Review**: upload a CV PDF or screenshot. The vision model analyses the actual page and suggests changes to visual hierarchy, readability and job relevance.

## Requirements

- VS Code with an integrated terminal
- Node.js 20.19 or later, preferably Node.js 22 LTS
- npm
- A Google Gemini API key with access to a model supporting images, PDFs and audio
- Internet access for dependency installation and model requests
- Chrome or Edge is recommended for browser microphone recording

No Python environment or separate web server is needed. The existing React, Express and TypeScript application runs through the same Node process.

## Run in VS Code

1. Unzip this project, open the `CareerOS` folder in VS Code, and open Terminal > New Terminal.
2. From the folder containing `package.json`, install the original project dependencies:

   ```bash
   npm ci
   ```

3. Copy `.env.example` to `.env`. On macOS or Linux:

   ```bash
   cp .env.example .env
   ```

   On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

4. Open `.env` and set your own key:

   ```dotenv
   GEMINI_API_KEY=put_your_key_here
   GEMINI_GENERATION_MODEL=gemini-3.5-flash-lite
   GEMINI_EMBEDDING_MODEL=gemini-embedding-2
   GEMINI_MULTIMODAL_MODEL=gemini-3.8-flash
   ```

   The generation and embedding defaults are inherited from the original project. Model availability is controlled by Google and your API access. Replace the model names if your account reports that one is unavailable. Never commit `.env` or include it in an assignment ZIP.

5. Check and launch:

   ```bash
   npm run typecheck
   npm test
   npm run build
   npm run dev
   ```

6. Open `http://localhost:3000` in your browser. Keep the terminal running while using the application.

Use `Ctrl+C` to stop the development server. You do not need to run `npm run build` before every development launch; `npm run dev` handles changes automatically.

## A complete workflow

1. Start a candidate and enter a natural language introduction.
2. Review the extracted draft facts. Before locking the profile, click **Career Tools > Project Evidence**.
3. Upload a project screenshot or small PDF and select **Analyse Evidence**. Only directly visible observations should be treated as evidence.
4. Confirm the skills you personally demonstrated and optionally enter a truthful achievement statement. Choose **Confirm and Add to Draft**.
5. Return to the original profile workflow, review the updated facts and complete the agent follow-ups. Confirm and lock the profile.
6. Retrieve jobs and select one for CV generation. The approved draft facts now belong to the confirmed profile and can be used in CV tailoring.
7. In the CV editor, select **Review CV Layout** and then **Review Current CV**. The application renders the current edited CV PDF and sends it to the vision model. You can also upload a different CV PDF or screenshot manually.
8. Choose **Career Tools > Interview Practice**, choose a job, get a question, record an answer, stop recording and request feedback. Uploading an existing audio file is also supported.

The original Assignment 1 workflow remains available without using any career tools.

## Supported files and limitations

- Project Evidence and CV Review: PNG, JPEG, WebP or PDF.
- Interview Practice: WebM, WAV, MP3/MPEG, MP4, OGG, AAC, FLAC or M4A audio.
- File size: 7 MB maximum each. Short audio recordings are recommended.
- Files are passed inline through the local Express server to the configured Gemini API. They are not persisted to disk by the new features. Gemini processes them as an external provider.
- Session profiles and evidence are held in memory. Restarting the server loses the active candidate sessions, as in the original project.
- Profile locking is retained: new evidence can be inspected after confirmation, but it cannot silently change an already confirmed profile. Start a new candidate for a new confirmed version.
- The interview feedback is coaching, not an objective assessment of employability. CV Review does not guarantee ATS compatibility or recruitment results.
- Microphone recording typically requires localhost or HTTPS. If permission is denied, use an uploaded recording.

## New source files

- `src/services/careerToolsService.ts`: file checks, Gemini multimodal calls, evidence confirmation, interview evaluation and CV review.
- `src/components/career/CareerToolsScreen.tsx`: React components for the three tools, recording and uploads.
- `tests/careerTools.test.ts`: deterministic media validation, candidate isolation and evidence approval checks.

The new endpoints are registered in `src/server/index.ts`. `ProfileWorkflow.tsx` displays Career Tools, and `CVTailorScreen.tsx` links to CV Review. The server JSON request limit has been raised for small base64 file uploads.

## Tests and evaluation

Run the deterministic test suite using `npm test`, and the TypeScript checker using `npm run typecheck`. Existing Assignment 1 regression tests should still pass. Real Gemini responses must be separately tested using an actual key and realistic documents and audio recordings.

For Assignment 3, report both correctly supported results and failures. At minimum test a clean project screenshot, an ambiguous screenshot, a scanned CV, one spoken interview answer, an unconfirmed claim and two separate candidate sessions. Do not present hypothetical example responses as real evaluation results.

## Common problems

- **`tsc` or `tsx` not found**: run `npm ci` inside the folder containing `package.json` before running project scripts.
- **`npm ci` fails**: check Node/npm versions, internet access and whether the lockfile was preserved. Use `npm install` only if you intentionally need to update the lockfile.
- **Missing Gemini API key**: set `GEMINI_API_KEY` in `.env` and restart the server.
- **Model not found / quota exceeded**: check the model IDs and available quota in your own Google AI Studio account. A different model may be needed for your account.
- **Microphone unavailable**: use localhost or HTTPS, permit browser microphone access, or upload a short audio file.
- **File rejected**: check the extension, supported MIME type, actual file format and 7 MB size limit.
- **No effect on a confirmed profile**: this is intentional. Only a user-approved addition to an unlocked draft can become a candidate fact.

## Assessment preparation

The code and included sample materials are a starting point for your group's implementation and tests. Confirm the permitted use of the Assignment 1 foundation, demonstrate each person's actual work, and follow the course's AI-use declaration requirements. Run and document the live tests yourself before submission.


## Team Visual Profile and evidence additions

This integrated version includes manual Modern, Classic and Creative Visual Profile styles, AI-assisted profile design, approved-evidence captions in CV PDFs, and new tests. See `INTEGRATION_README.md` for feature testing, merged-file details and limitations.
