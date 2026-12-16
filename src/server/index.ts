import { Router } from "express";
import fs from "node:fs";
import path from "node:path";
import { getServerConfig } from "./config.ts";
import { getAllJobs, getJobByDocumentId } from "../services/jobService.ts";
import {
  createUserSession,
  getUserSession,
  addUserTurn,
  calculateProfileCompleteness,
  acceptInitialProfileReview,
  confirmProfile,
  getConfirmedProfile,
  computeProfileHash,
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
import {
  getOrCreateAgentState,
  runAgentLoop,
  handleAgentUserTurn,
  runJobRetrievalAgentStep,
} from "../services/agentService.ts";
import { analyzeJobForProfile } from "../services/jobAnalysisService.ts";
import {
  generateGroundedCV,
  generateAIGroundedCV,
  validateCVGrounding,
  auditCVFactuality,
  auditCVFactualityWithSemanticChecks,
  repairCVWithGroundedFacts,
} from "../services/cvGenerationService.ts";
import { buildCVPdfDocument } from "../services/pdfExportService.ts";
import { buildEvidenceItems, getApprovedEvidence } from "../services/evidenceSummaryService.ts";
import { designProfile, profileToDesignInput } from "../services/profileDesignService.ts";
import type { EligibleConfirmedNoneCategory } from "../types/profile.ts";
import { GeneratedCVDocumentSchema } from "../types/cv.ts";

import { analyzeEvidence, approveEvidence, listEvidence, suggestInterviewQuestion, evaluateInterview, reviewCV, MediaInputSchema } from "../services/careerToolsService.ts";
import { z } from "zod";
import { aiUsageStats, errorStatus, publicErrorMessage } from "./aiGuard.ts";
import {
  admitNewSession,
  reusableCandidate,
  sendAdmissionRefusal,
  browserSessionMiddleware,
  claimCandidate,
  ownsCandidate,
  rejectNotOwned,
  sessionStats,
} from "./sessionGuard.ts";

const CareerMediaRequestSchema = z.object({
  userId: z.string().min(1),
  file: MediaInputSchema,
});

function careerError(res: import("express").Response, error: unknown) {
  if (error instanceof z.ZodError) {
    res.status(400).json({ error: "The request was not in the expected format. Check the file type and try again." });
    return;
  }
  res.status(errorStatus(error, 400)).json({ error: publicErrorMessage(error, "The request failed.") });
}

/** Never send raw provider errors, keys or stack traces to the browser. */
function sendError(res: import("express").Response, error: unknown, status: number) {
  res.status(errorStatus(error, status)).json({ error: publicErrorMessage(error) });
}

export const apiRouter = Router();

// ---- Public-demo protections --------------------------------------------------------------
// 1. Every API client gets a random HttpOnly browser-session cookie (and request context).
apiRouter.use(browserSessionMiddleware);

// 2. Simple per-IP request rate limit (in memory; resets on restart). Client IPs come from
//    Express's req.ip, which honours X-Forwarded-For only from the configured trusted proxy.
const API_RATE_WINDOW_MS = 5 * 60_000;
const API_RATE_LIMIT = Number(process.env.API_RATE_LIMIT_PER_5_MIN) || 300;
const apiHits = new Map<string, number[]>();
setInterval(() => {
  const now = Date.now();
  for (const [ip, times] of apiHits) {
    const kept = times.filter((t) => now - t < API_RATE_WINDOW_MS);
    if (kept.length) apiHits.set(ip, kept); else apiHits.delete(ip);
  }
}, API_RATE_WINDOW_MS).unref();
apiRouter.use((req, res, next) => {
  if (req.path === "/health" || req.path === "/ready") return next();
  const now = Date.now();
  const ip = req.ip || "unknown";
  const times = (apiHits.get(ip) || []).filter((t) => now - t < API_RATE_WINDOW_MS);
  if (times.length >= API_RATE_LIMIT) {
    res.status(429).json({ error: "Too many requests from this network. Please wait a few minutes and try again." });
    return;
  }
  times.push(now);
  apiHits.set(ip, times);
  next();
});

// 3. Candidate IDs in the body must belong to this browser session.
apiRouter.use((req, res, next) => {
  const ids = [req.body?.userId, req.body?.user_id, req.body?.cv?.user_id].filter(
    (v): v is string => typeof v === "string" && v.length > 0
  );
  for (const id of ids) {
    if (!ownsCandidate(req, id)) return rejectNotOwned(res);
    claimCandidate(req, id);
  }
  next();
});

// 4. Candidate IDs in the path must belong to this browser session.
apiRouter.param("userId", (req, res, next, userId: string) => {
  if (!ownsCandidate(req, userId)) return rejectNotOwned(res);
  claimCandidate(req, userId);
  next();
});

// Career tools share the original candidate sessions and confirmed profile.
apiRouter.get("/career/evidence/:userId", (req, res) => {
  try { res.json({ records: listEvidence(req.params.userId) }); }
  catch (error) { careerError(res, error); }
});

apiRouter.post("/career/evidence/analyze", async (req, res) => {
  try {
    const body = CareerMediaRequestSchema.parse(req.body);
    res.json({ record: await analyzeEvidence(body.userId, body.file) });
  } catch (error) { careerError(res, error); }
});

apiRouter.post("/career/evidence/approve", (req, res) => {
  try {
    const body = z.object({ userId: z.string(), recordId: z.string(),
      selectedSkills: z.array(z.string()).max(8), achievement: z.string().max(320) }).parse(req.body);
    res.json(approveEvidence(body.userId, body.recordId, body.selectedSkills, body.achievement));
  } catch (error) { careerError(res, error); }
});

apiRouter.post("/career/interview/question", (req, res) => {
  try {
    const body = z.object({ userId: z.string(), documentId: z.string() }).parse(req.body);
    res.json({ question: suggestInterviewQuestion(body.userId, body.documentId) });
  } catch (error) { careerError(res, error); }
});

apiRouter.post("/career/interview/evaluate", async (req, res) => {
  try {
    const body = CareerMediaRequestSchema.extend({ documentId: z.string(), question: z.string() }).parse(req.body);
    res.json({ feedback: await evaluateInterview(body.userId, body.documentId, body.question, body.file) });
  } catch (error) { careerError(res, error); }
});

apiRouter.post("/career/cv-review/current", async (req, res) => {
  try {
    const body = z.object({ userId: z.string(), documentId: z.string(), cv: GeneratedCVDocumentSchema }).parse(req.body);
    const profile = getConfirmedProfile(body.userId);
    if (!profile || profile.profile_hash !== computeProfileHash(profile)) throw new Error("A valid confirmed profile is required.");
    if (body.cv.user_id !== body.userId || body.cv.profile_hash !== profile.profile_hash || body.cv.job_document_id !== body.documentId) {
      throw new Error("This CV does not match the confirmed candidate and selected job.");
    }
    const pdf = buildCVPdfDocument(body.cv, { includeProvenanceAppendix: false });
    const buffer = Buffer.from(pdf.output("arraybuffer"));
    res.json({ review: await reviewCV(body.userId, body.documentId, {
      filename: "current-cv.pdf", mimeType: "application/pdf", data: buffer.toString("base64"),
    }) });
  } catch (error) { careerError(res, error); }
});

apiRouter.post("/career/cv-review", async (req, res) => {
  try {
    const body = CareerMediaRequestSchema.extend({ documentId: z.string() }).parse(req.body);
    res.json({ review: await reviewCV(body.userId, body.documentId, body.file) });
  } catch (error) { careerError(res, error); }
});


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
    build: process.env.BUILD_ID || "local",
    ai: aiUsageStats(),
    sessions: sessionStats(),
  });
});

/** Readiness: the job dataset loads and the process can serve requests. No secrets or personal data. */
apiRouter.get("/ready", (_req, res) => {
  try {
    const jobs = getAllJobs();
    res.status(jobs.length > 0 ? 200 : 503).json({ ready: jobs.length > 0, jobs: jobs.length, build: process.env.BUILD_ID || "local" });
  } catch {
    res.status(503).json({ ready: false });
  }
});

apiRouter.get("/jobs", (_req, res) => {
  try {
    const jobs = getAllJobs();
    res.json({ jobs, total: jobs.length });
  } catch (error) {
    sendError(res, error, 500);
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
    sendError(res, error, 500);
  }
});

/**
 * POST /api/profile/start
 * Initializes a new user profile session with empty draft.
 */
apiRouter.post("/profile/start", (req, res) => {
  try {
    // Reloads and repeat clicks reuse this browser's blank profile rather than creating more.
    const reuseId = reusableCandidate(req);
    let session = reuseId ? getUserSession(reuseId) : undefined;
    if (!session) {
      const admitted = admitNewSession(req);
      if (!admitted.ok) {
        sendAdmissionRefusal(res, admitted);
        return;
      }
      session = createUserSession();
      claimCandidate(req, session.user_id, true);
    }
    const report = calculateProfileCompleteness(session.draft);
    res.json({
      user_id: session.user_id,
      draft: session.draft,
      report,
      turns: session.turns,
      initial_profile_review_accepted: session.initial_profile_review_accepted,
    });
  } catch (error) {
    sendError(res, error, 500);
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

    if (introduction.length > 6000) {
      res.status(400).json({ error: "Please keep the introduction under 6,000 characters." });
      return;
    }
    let targetId: string | undefined = user_id;
    if (!targetId) {
      targetId = reusableCandidate(req);
      if (!targetId) {
        const admitted = admitNewSession(req);
        if (!admitted.ok) {
          sendAdmissionRefusal(res, admitted);
          return;
        }
      }
    }
    const result = await processIntroductionExtraction(introduction.trim(), targetId);
    claimCandidate(req, result.userId);
    res.json({
      user_id: result.userId,
      turn: result.turn,
      draft: result.draft,
      report: result.report,
      extraction: result.extraction,
    });
  } catch (error) {
    const msg = (error as Error).message;
    if (msg.includes("User session not found")) {
      rejectNotOwned(res);
      return;
    }
    sendError(res, error, 500);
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
    sendError(res, error, 500);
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
    sendError(res, error, 400);
  }
});

/**
 * POST /api/profile/:userId/accept-review
 * Validates current draft, calculates deterministic completeness,
 * and sets initial_profile_review_accepted = true without locking profile.
 */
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
    sendError(res, error, 400);
  }
});

/**
 * POST /api/profile/:userId/confirm
 * Validates deterministic completeness and locks profile into ConfirmedProfile.
 */
apiRouter.post("/profile/:userId/confirm", (req, res) => {
  try {
    const { userId } = req.params;
    const session = getUserSession(userId);
    if (!session) {
      res.status(404).json({ error: `User session not found for "${userId}"` });
      return;
    }
    const confirmed = confirmProfile(userId);
    res.json({
      confirmed_profile: confirmed,
      is_locked: true,
    });
  } catch (error) {
    sendError(res, error, 400);
  }
});

/**
 * GET /api/profile/:userId/confirmed
 * Retrieves confirmed profile if locked.
 */
apiRouter.get("/profile/:userId/confirmed", (req, res) => {
  try {
    const { userId } = req.params;
    const confirmed = getConfirmedProfile(userId);
    if (!confirmed) {
      res.status(404).json({ error: `No confirmed profile found for "${userId}".` });
      return;
    }
    res.json({ confirmed_profile: confirmed });
  } catch (error) {
    sendError(res, error, 500);
  }
});

/**
 * Agent Endpoints
 */
apiRouter.get("/agent/:userId/state", (req, res) => {
  try {
    const state = getOrCreateAgentState(req.params.userId);
    res.json(state);
  } catch (error) {
    sendError(res, error, 500);
  }
});

apiRouter.post("/agent/:userId/run", async (req, res) => {
  try {
    const state = await runAgentLoop(req.params.userId);
    res.json(state);
  } catch (error) {
    sendError(res, error, 500);
  }
});

apiRouter.post("/agent/:userId/user-turn", async (req, res) => {
  try {
    const { answer } = req.body || {};
    if (!answer || typeof answer !== "string" || !answer.trim()) {
      res.status(400).json({ error: "Answer text is required." });
      return;
    }
    const state = await handleAgentUserTurn(req.params.userId, answer.trim());
    res.json(state);
  } catch (error) {
    sendError(res, error, 500);
  }
});

/**
 * Job Retrieval Endpoint
 */
apiRouter.post("/jobs/retrieve/:userId", async (req, res) => {
  try {
    const result = await runJobRetrievalAgentStep(req.params.userId);
    res.json({
      ...result.retrieval,
      agent_trace_event: result.trace_event,
    });
  } catch (error) {
    sendError(res, error, 400);
  }
});

/**
 * AI Profile Designer: Gemini chooses style, section order, highlighted skills and a tagline
 * for the one-page Visual Profile. Never invents facts; falls back to rules if the model fails.
 */
apiRouter.post("/profile/design/:userId", async (req, res) => {
  try {
    const profile = getConfirmedProfile(req.params.userId);
    if (!profile) {
      res.status(400).json({ error: "Profile must be confirmed before designing a visual profile." });
      return;
    }
    let evidence: Awaited<ReturnType<typeof buildEvidenceItems>> = [];
    try {
      evidence = await buildEvidenceItems(getApprovedEvidence(req.params.userId));
    } catch {
      evidence = [];
    }
    const design = await designProfile(profileToDesignInput(profile, evidence));
    res.json({ design, evidence });
  } catch (error) {
    sendError(res, error, 500);
  }
});

/**
 * Job Analysis Endpoint
 */
apiRouter.post("/jobs/:documentId/analyze/:userId", async (req, res) => {
  try {
    const profile = getConfirmedProfile(req.params.userId);
    if (!profile) {
      res.status(400).json({ error: "Profile must be confirmed before analyzing jobs." });
      return;
    }
    const job = getJobByDocumentId(req.params.documentId);
    if (!job) {
      res.status(404).json({ error: `Job "${req.params.documentId}" not found.` });
      return;
    }
    const analysis = await analyzeJobForProfile(profile, job);
    res.json(analysis);
  } catch (error) {
    sendError(res, error, 500);
  }
});

/**
 * CV Generation & Validation Endpoints
 */
apiRouter.post("/cv/generate", async (req, res) => {
  try {
    const { userId, documentId } = req.body || {};
    if (!userId || !documentId) {
      res.status(400).json({ error: "userId and documentId are required." });
      return;
    }
    const profile = getConfirmedProfile(userId);
    if (!profile) {
      res.status(400).json({ error: "Profile must be confirmed before generating CV." });
      return;
    }
    const job = getJobByDocumentId(documentId);
    if (!job) {
      res.status(404).json({ error: `Job "${documentId}" not found.` });
      return;
    }
    // Generate AI-tailored CV with strict grounding and deterministic fallback
    const cv = await generateAIGroundedCV(profile, job);
    res.json(cv);
  } catch (error) {
    sendError(res, error, 500);
  }
});

apiRouter.post("/cv/validate", async (req, res) => {
  try {
    const { cv, userId, deterministicOnly } = req.body || {};
    if (!cv || !userId) {
      res.status(400).json({ error: "cv document and userId are required." });
      return;
    }
    const profile = getConfirmedProfile(userId);
    if (!profile) {
      res.status(400).json({ error: "No confirmed profile found for userId." });
      return;
    }
    const parsed = GeneratedCVDocumentSchema.safeParse(cv);
    if (!parsed.success) {
      res.status(400).json({ error: "CV schema validation failed.", details: parsed.error.issues });
      return;
    }
    if (parsed.data.user_id !== userId) {
      res.status(400).json({ error: "CV user_id does not match confirmed user." });
      return;
    }
    // The editor's manual-edit check uses only the deterministic audit: no model call, no cost,
    // and it never blocks export. The semantic (live AI) audit remains available for evaluation.
    const audit = deterministicOnly === true
      ? auditCVFactuality(parsed.data, profile)
      : await auditCVFactualityWithSemanticChecks(parsed.data, profile);
    res.json(audit);
  } catch (error) {
    sendError(res, error, 500);
  }
});

apiRouter.post("/cv/repair", (req, res) => {
  try {
    const { cv, userId, documentId } = req.body || {};
    if (!cv || !userId) {
      res.status(400).json({ error: "cv document and userId are required." });
      return;
    }
    const profile = getConfirmedProfile(userId);
    if (!profile) {
      res.status(400).json({ error: "No confirmed profile found for userId." });
      return;
    }
    const targetDocId = documentId || cv.job_document_id;
    const job = getJobByDocumentId(targetDocId);
    if (!job) {
      res.status(404).json({ error: `Job "${targetDocId}" not found.` });
      return;
    }
    const repairedCV = repairCVWithGroundedFacts(cv, profile, job);
    const audit = auditCVFactuality(repairedCV, profile);
    res.json({ cv: repairedCV, audit });
  } catch (error) {
    sendError(res, error, 500);
  }
});

apiRouter.post("/cv/pdf", async (req, res) => {
  try {
    const { cv, userId, includeProvenanceAppendix } = req.body || {};
    if (!cv) {
      res.status(400).json({ error: "cv document is required." });
      return;
    }
    const targetUserId = userId || cv.user_id;
    if (!targetUserId) {
      res.status(400).json({ error: "userId is required for PDF export." });
      return;
    }

    const profile = getConfirmedProfile(targetUserId);
    if (!profile) {
      res.status(400).json({ error: "Candidate profile is not confirmed." });
      return;
    }

    const parsedCV = GeneratedCVDocumentSchema.safeParse(cv);
    if (!parsedCV.success) {
      res.status(400).json({ error: "CV schema validation failed.", details: parsedCV.error.issues });
      return;
    }
    if (parsedCV.data.user_id !== targetUserId) {
      res.status(400).json({ error: "CV user_id does not match confirmed user." });
      return;
    }

    // Strict SHA-256 profile hash verification
    const expectedHash = computeProfileHash(profile);
    if (profile.profile_hash !== expectedHash || parsedCV.data.profile_hash !== profile.profile_hash) {
      res.status(400).json({ error: "Profile hash verification failed." });
      return;
    }

    // Multimodal feature: add candidate-approved project evidence (never blocks the export)
    let evidence: Awaited<ReturnType<typeof buildEvidenceItems>> = [];
    try {
      evidence = await buildEvidenceItems(getApprovedEvidence(targetUserId));
    } catch {
      evidence = [];
    }
    const doc = buildCVPdfDocument(parsedCV.data, {
      includeProvenanceAppendix: Boolean(includeProvenanceAppendix),
      evidence,
    });
    const dataUri = doc.output("datauristring");
    res.json({ dataUri });
  } catch (error) {
    sendError(res, error, 500);
  }
});

apiRouter.get("/evaluation/benchmark", (_req, res) => {
  try {
    const reportPath = path.resolve(process.cwd(), "evaluation/evaluation_report.json");
    const predictionsPath = path.resolve(process.cwd(), "evaluation/predictions.json");
    let reportData = null;
    let predictionsData = null;
    if (fs.existsSync(reportPath)) {
      reportData = JSON.parse(fs.readFileSync(reportPath, "utf-8"));
    }
    if (fs.existsSync(predictionsPath)) {
      predictionsData = JSON.parse(fs.readFileSync(predictionsPath, "utf-8"));
    }
    res.json({
      report: reportData,
      predictions: predictionsData,
    });
  } catch (err) {
    sendError(res, err, 500);
  }
});
