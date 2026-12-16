# CareerOS team integration notes

## Starting point

The project starts from `CareerOS_Complete_Project(1).zip` and preserves the existing React / Express CV Builder and its Project Evidence, Interview Practice and CV Review tools.

## Included teammate contributions

- The original `Archive.zip` contains Aayushi's initial `VisualProfileScreen.tsx` and `ProfileWorkflow.tsx`.
- `Insha_changes_final.zip` has later versions of both of those files. These are not byte-identical to Archive, but they retain the three manual styles and one-page visual profile while adding a Gemini design workflow.
- All nine files in `Insha_changes_final.zip` were merged into the base, including two new tests.
- The new AI Profile Designer proposes Modern, Classic or Creative style, section ordering, highlighted skills and a short tagline. A validated rule-based design is used if AI fails.
- CV PDF export now supports an additional section summarising candidate-approved evidence. The included `pdfExportService.ts` is Insha's more detailed CV layout, and `src/server/index.ts` calls the evidence-caption service when exporting.
- The earlier Project Evidence, Interview Practice and CV Review features remain in the integrated workflow.

## Targeted existing bug fix

The old project extraction regular expression could consume text beyond the end of a sentence, causing `SQL` to be missed in the multi-evidence user turn test. In `src/services/profileExtractionService.ts` the matcher now stops at sentence boundaries and still supports a technology such as `Node.js`.

## Important PDF distinction

This integrated branch includes the detailed CV PDF layout and evidence section from Insha's ZIP. The **separate** `CareerOS_Professional_ATS_PDF_Patch.zip` was not applied here, because both patches replace the same PDF and server files and would require a separate template-selector merge. Do not blindly copy the old ATS patch on top or you may lose the evidence section. The Visual Profile PDF remains its own one-page document.

## What has been checked

> **Historical (written before dependencies could be installed).** Current, actually-run results are in `VERIFICATION_STATUS.md`. Deployment is described in `docs/DEPLOYMENT.md`.

- Confirmed which filenames exist in each submitted ZIP and compared the two versions of the Visual Profile UI.
- Checked the TypeScript and TSX source for syntax parsing errors and checked relative import targets (including TS files imported using `.js` paths).
- Checked the UI-to-server route names for the added feature.
- Checked that the previously reported SQL project extraction bug is addressed in a standalone regex probe.

The complete npm `typecheck`, `test` and `build` commands could not be executed in this environment because installing dependencies from npm was unavailable. Live Gemini responses have not been independently verified. Please run all three commands locally before submission and resolve any remaining compiler/test/API issues.

## How to run on your Mac in VS Code

1. Unzip and open the `CareerOS_Integrated` folder in VS Code.
2. Open Terminal and run `node -v`, then `npm ci`.
3. Create `.env` with `cp .env.example .env` (not `Copy-Item`, which is for Windows).
4. Add a real `GEMINI_API_KEY` and verify all model names in `.env` are available to your API key.
5. Run `npm run typecheck`, `npm test`, `npm run build`, then `npm run dev`.
6. Open `http://localhost:3000`.

## Testing the merged features

- **Visual Profile:** Create and confirm a candidate, click Visual Profile, switch among Modern, Classic and Creative, download a one-page PDF and click Design with AI. Check that it reports model or rule-based design and prints only confirmed facts.
- **Evidence-enriched CV:** Before profile confirmation, use Career Tools > Project Evidence, upload and analyse an image, approve truthful suggestions, then confirm the profile, select a job, generate a CV and export the PDF. Look for the additional evidence section.
- **Original tools:** Test Interview Practice with recorded audio and CV Review with a generated CV as well as job matching and ordinary PDF export.
- **Regression:** Run `npm test` and verify that both new test files and the existing agent tests pass. Rerun with a real model when you want to verify AI calls, rather than relying solely on mocked responses.

## Team integration ownership

These files should be treated as shared integration points: `src/components/ProfileWorkflow.tsx`, `src/server/index.ts` and `src/services/pdfExportService.ts`. Ask teammates to merge changes through a common branch rather than overwriting the three files independently.
