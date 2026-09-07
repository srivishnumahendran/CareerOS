import { Router } from "express";
import { getServerConfig } from "./config.ts";
import { getAllJobs, getJobByDocumentId } from "../services/jobService.ts";
import {
  createUserSession,
  getUserSession,
  addUserTurn,
  calculateProfileCompleteness,
  acceptInitialProfileReview,
  removeFact,
  updateFact,
  addEducationFact,
  addSkillFact,
  addExperienceFact,
  addProjectFact,
  addAchievementFact,
  setContactDetails,
  setJobGoal,
  markSectionConfirmedNone,
} from "../services/profileService.ts";
import { processIntroductionExtraction } from "../services/profileExtractionService.ts";
import type { EligibleConfirmedNoneCategory } from "../types/profile.ts";

export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  const config = getServerConfig();
  res.json({
    status: "ok",
    service: "Evidence-Based AI CV Builder API",
    version: "0.2.0-p04",
    models: {
      generation: config.GEMINI_GENERATION_MODEL,
      embedding: config.GEMINI_EMBEDDING_MODEL,
    },
    apiKeyConfigured: Boolean(
      config.GEMINI_API_KEY && config.GEMINI_API_KEY !== "YOUR_GEMINI_API_KEY"
    ),
  });
});

apiRouter.get("/jobs", (_req, res) => {
  try {
    const jobs = getAllJobs();
    res.json({ jobs, total: jobs.length });
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

apiRouter.get("/jobs/:documentId", (req, res) => {
  try {
    const job = getJobByDocumentId(req.params.documentId);
    if (!job) {
      res
        .status(404)
        .json({ error: `Job with document_id "${req.params.documentId}" not found` });
      return;
    }
    res.json(job);
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

/**
 * POST /api/profile/start
 * Initializes a new user profile session with empty draft.
 */
apiRouter.post("/profile/start", (_req, res) => {
  try {
    const session = createUserSession();
    const report = calculateProfileCompleteness(session.draft);
    res.json({
      user_id: session.user_id,
      draft: session.draft,
      report,
      turns: session.turns,
      initial_profile_review_accepted: session.initial_profile_review_accepted,
    });
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

/**
 * POST /api/profile/extract-introduction
 * Accepts user's natural language introduction, validates via Gemini,
 * applies facts to ProfileDraft with provenance, and returns the updated state.
 */
apiRouter.post("/profile/extract-introduction", async (req, res) => {
  try {
    const { introduction, user_id } = req.body || {};
    if (!introduction || typeof introduction !== "string" || introduction.trim().length === 0) {
      res.status(400).json({ error: "Introduction text is required." });
      return;
    }

    const result = await processIntroductionExtraction(introduction.trim(), user_id);
    res.json({
      user_id: result.userId,
      turn: result.turn,
      draft: result.draft,
      report: result.report,
      extraction: result.extraction,
    });
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

/**
 * GET /api/profile/:userId
 * Retrieves user's session, draft, completeness report, and turn provenance.
 */
apiRouter.get("/profile/:userId", (req, res) => {
  try {
    const session = getUserSession(req.params.userId);
    if (!session) {
      res.status(404).json({ error: `User session not found for "${req.params.userId}"` });
      return;
    }
    const report = calculateProfileCompleteness(session.draft);
    res.json({
      user_id: session.user_id,
      draft: session.draft,
      report,
      turns: session.turns,
      initial_profile_review_accepted: session.initial_profile_review_accepted,
      is_locked: session.is_locked,
    });
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

/**
 * POST /api/profile/:userId/correction
 * Applies explicit user correction/addition/removal with a new UserTurn (type: correction).
 */
apiRouter.post("/profile/:userId/correction", (req, res) => {
  try {
    const { userId } = req.params;
    const session = getUserSession(userId);
    if (!session) {
      res.status(404).json({ error: `User session not found for "${userId}"` });
      return;
    }
    if (session.is_locked) {
      res.status(400).json({ error: "Cannot correct a locked profile." });
      return;
    }

    const { action, section, fact_id, data, raw_statement } = req.body || {};

    if (!action || !section) {
      res.status(400).json({ error: "Both 'action' and 'section' are required." });
      return;
    }

    // Build evidence text for the correction turn
    const statementText =
      raw_statement?.trim() ||
      `User correction on ${section} (${action})${fact_id ? ` for fact ${fact_id}` : ""}`;

    const turn = addUserTurn(userId, "correction", statementText);

    switch (action) {
      case "mark_none": {
        if (section === "contact_details" || section === "job_goal") {
          res.status(400).json({
            error: `Section "${section}" cannot be marked as confirmed_none.`,
          });
          return;
        }
        markSectionConfirmedNone(
          userId,
          section as EligibleConfirmedNoneCategory,
          turn.turn_id
        );
        break;
      }

      case "remove_fact": {
        if (!fact_id) {
          res.status(400).json({ error: "fact_id is required for remove_fact." });
          return;
        }
        removeFact(
          userId,
          section as EligibleConfirmedNoneCategory,
          fact_id,
          turn.turn_id
        );
        break;
      }

      case "update_fact": {
        if (!fact_id || !data) {
          res
            .status(400)
            .json({ error: "fact_id and data are required for update_fact." });
          return;
        }
        updateFact(
          userId,
          section as EligibleConfirmedNoneCategory,
          fact_id,
          turn.turn_id,
          data
        );
        break;
      }

      case "add_fact": {
        if (!data) {
          res.status(400).json({ error: "data is required for add_fact." });
          return;
        }
        if (section === "education") {
          addEducationFact(userId, [turn.turn_id], data);
        } else if (section === "skills") {
          addSkillFact(userId, [turn.turn_id], data.name);
        } else if (section === "experience") {
          addExperienceFact(userId, [turn.turn_id], data);
        } else if (section === "projects") {
          addProjectFact(userId, [turn.turn_id], data);
        } else if (section === "achievements") {
          addAchievementFact(userId, [turn.turn_id], data);
        } else {
          res
            .status(400)
            .json({ error: `Section "${section}" does not support add_fact.` });
          return;
        }
        break;
      }

      case "update_contact": {
        setContactDetails(userId, [turn.turn_id], data || {});
        break;
      }

      case "update_job_goal": {
        setJobGoal(userId, [turn.turn_id], data || {});
        break;
      }

      default:
        res.status(400).json({ error: `Unsupported action: "${action}"` });
        return;
    }

    const updatedSession = getUserSession(userId)!;
    const report = calculateProfileCompleteness(updatedSession.draft);
    res.json({
      draft: updatedSession.draft,
      report,
      turn,
      initial_profile_review_accepted: updatedSession.initial_profile_review_accepted,
    });
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

/**
 * POST /api/profile/:userId/accept-review
 * Validates current draft, calculates deterministic completeness,
 * and sets initial_profile_review_accepted = true without locking profile.
 */
apiRouter.post("/api/profile/:userId/accept-review", (req, res) => {
  try {
    const { userId } = req.params;
    const session = getUserSession(userId);
    if (!session) {
      res.status(404).json({ error: `User session not found for "${userId}"` });
      return;
    }
    const result = acceptInitialProfileReview(userId);
    res.json({
      draft: result.draft,
      report: result.report,
      initial_profile_review_accepted: true,
    });
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

// Also support route without /api prefix if router is mounted at /api
apiRouter.post("/profile/:userId/accept-review", (req, res) => {
  try {
    const { userId } = req.params;
    const session = getUserSession(userId);
    if (!session) {
      res.status(404).json({ error: `User session not found for "${userId}"` });
      return;
    }
    const result = acceptInitialProfileReview(userId);
    res.json({
      draft: result.draft,
      report: result.report,
      initial_profile_review_accepted: true,
    });
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});
