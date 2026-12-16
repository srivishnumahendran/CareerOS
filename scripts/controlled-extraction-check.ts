/**
 * Controlled development check for Gemini profile extraction (Milestone P04).
 * Uses a synthetic student introduction to verify:
 * - explicit facts extracted
 * - no unsupported facts added
 * - experience confirmed_none because absence was explicit
 * - unspecified achievements remain unknown
 */

import dotenv from "dotenv";
dotenv.config();

import { processIntroductionExtraction } from "../src/services/profileExtractionService.ts";
import { getServerConfig } from "../src/server/config.ts";

async function runCheck() {
  const config = getServerConfig();
  console.log(`[P04 Controlled Check] Model: ${config.GEMINI_GENERATION_MODEL}`);

  if (!config.GEMINI_API_KEY || config.GEMINI_API_KEY === "YOUR_GEMINI_API_KEY") {
    console.log(
      "[P04 Controlled Check] NOT VERIFIED: GEMINI_API_KEY is not configured in this environment."
    );
    console.log(
      "To test live extraction manually, configure GEMINI_API_KEY in .env and run:"
    );
    console.log("  npx tsx scripts/controlled-extraction-check.ts");
    return;
  }

  const syntheticIntro =
    "My name is Test User and my email is test@example.com. " +
    "I am studying a Bachelor of Computer Science at Example University. " +
    "I know Python and SQL. I have no work experience. " +
    "I built a small movie recommendation project using Python. " +
    "I am looking for a graduate machine learning role.";

  console.log("\n[P04 Controlled Check] Sending synthetic introduction to Gemini...");
  try {
    const result = await processIntroductionExtraction(syntheticIntro);
    console.log("\n--- EXTRACTION RESULT ---");
    console.log("User ID:", result.userId);
    console.log("Provenance Turn ID:", result.turn.turn_id);
    console.log("Contact Details:", JSON.stringify(result.draft.contact_details, null, 2));
    console.log("Education Items:", JSON.stringify(result.draft.education.items, null, 2));
    console.log("Skills Items:", JSON.stringify(result.draft.skills.items, null, 2));
    console.log("Experience Status:", result.draft.experience.status);
    console.log("Projects Items:", JSON.stringify(result.draft.projects.items, null, 2));
    console.log("Achievements Status:", result.draft.achievements.status);
    console.log("Job Goal:", JSON.stringify(result.draft.job_goal, null, 2));
    console.log("\nCompleteness Report Summary:");
    console.log("Overall Complete:", result.report.complete);
    console.log("Unresolved Categories:", result.report.unresolved_categories);

    // Assertions for controlled verification
    const hasName = result.draft.contact_details.data?.name?.toLowerCase().includes("test user") ?? false;
    const hasEmail = result.draft.contact_details.data?.email === "test@example.com";
    const expConfirmedNone = result.draft.experience.status === "confirmed_none";
    const achievementsUnknown = result.draft.achievements.status === "unknown";
    const noUnsupportedFacts =
      result.draft.experience.items.length === 0 &&
      result.draft.achievements.items.length === 0 &&
      result.draft.skills.items.every((s) => ["python", "sql"].includes(s.name.toLowerCase()));

    console.log("\n--- VERIFICATION CHECKS ---");
    console.log(`- Contact name & email extracted: ${hasName && hasEmail ? "PASS" : "FAIL"}`);
    console.log(`- Experience confirmed_none (explicit absence): ${expConfirmedNone ? "PASS" : "FAIL"}`);
    console.log(`- Achievements unknown (not mentioned): ${achievementsUnknown ? "PASS" : "FAIL"}`);
    console.log(`- No unsupported facts added: ${noUnsupportedFacts ? "PASS" : "FAIL"}`);

    const allPassed = hasName && hasEmail && expConfirmedNone && achievementsUnknown && noUnsupportedFacts;
    if (allPassed) {
      console.log("\n[P04 Controlled Check] VERIFIED: All programmatic checks passed.");
    } else {
      console.error("\n[P04 Controlled Check] FAILED: One or more programmatic assertions failed.");
      process.exitCode = 1;
    }
  } catch (err) {
    console.error("[P04 Controlled Check] Error during live Gemini call:", (err as Error).message);
    process.exitCode = 1;
  }
}

runCheck();
