import { ConfirmedProfile } from "../types/profile.ts";
import { JobRecord } from "../types/schemas.ts";
import { RetrievedJob, RetrievalResult } from "../types/retrieval.ts";
import { getAllJobs } from "./jobService.ts";
import {
  cosineSimilarity,
  embedText,
  getJobsEmbeddings,
  getEmbeddingBackend,
} from "./embeddingService.ts";
import { getServerConfig } from "../server/config.ts";

/**
 * Constructs candidate query text strictly from confirmed profile facts.
 * Never adds facts or keywords that were not confirmed by the candidate.
 */
export function buildCandidateQueryText(profile: ConfirmedProfile): string {
  const parts: string[] = [];

  if (profile.job_goal.data?.primary_goal) {
    parts.push(`Job Goal: ${profile.job_goal.data.primary_goal}`);
  }
  if (profile.job_goal.data?.supporting_preferences?.length) {
    parts.push(`Preferences: ${profile.job_goal.data.supporting_preferences.join(", ")}`);
  }
  if (profile.skills.status === "provided" && profile.skills.items.length > 0) {
    parts.push(`Skills: ${profile.skills.items.map((s) => s.name).join(", ")}`);
  }
  if (profile.education.status === "provided" && profile.education.items.length > 0) {
    const edu = profile.education.items
      .map((e) => `${e.qualification} at ${e.institution}${e.details ? ` (${e.details})` : ""}`)
      .join("; ");
    parts.push(`Education: ${edu}`);
  }
  if (profile.experience.status === "provided" && profile.experience.items.length > 0) {
    const exp = profile.experience.items
      .map((e) => [e.role, e.organisation, e.type, e.dates, e.description].filter(Boolean).join(" | "))
      .filter((text) => text.length > 0)
      .join("; ");
    if (exp) parts.push(`Experience: ${exp}`);
  }
  if (profile.projects.status === "provided" && profile.projects.items.length > 0) {
    const proj = profile.projects.items
      .map(
        (p) =>
          `${p.title}${p.description ? `: ${p.description}` : ""}${
            p.technologies?.length ? ` (${p.technologies.join(", ")})` : ""
          }`
      )
      .join("; ");
    parts.push(`Projects: ${proj}`);
  }
  if (profile.achievements.status === "provided" && profile.achievements.items.length > 0) {
    const ach = profile.achievements.items
      .map((a) => `${a.title}${a.context ? ` (${a.context})` : ""}`)
      .join("; ");
    parts.push(`Achievements: ${ach}`);
  }

  return parts.join("\n");
}

/**
 * Extracts a supporting excerpt directly from the job description.
 * Programmatically guarantees that the excerpt is an exact substring of job.description.
 */
export function extractSupportingExcerpt(
  job: JobRecord,
  queryText: string
): string {
  const desc = job.description;

  // Split description into meaningful clauses / sentences
  const rawSegments = desc.split(/(?<=[.;:])\s+/);
  const candidateSegments = rawSegments.map((s) => s.trim()).filter((s) => s.length >= 25);

  if (candidateSegments.length === 0) {
    return desc.slice(0, Math.min(desc.length, 120));
  }

  const queryTokens = new Set(
    queryText
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 3)
  );

  let bestSegment = candidateSegments[0];
  let bestScore = -1;

  for (const segment of candidateSegments) {
    const segmentTokens = segment
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/);

    let matchCount = 0;
    for (const t of segmentTokens) {
      if (queryTokens.has(t)) {
        matchCount++;
      }
    }

    if (matchCount > bestScore) {
      bestScore = matchCount;
      bestSegment = segment;
    }
  }

  // Ensure exact substring check
  if (!desc.includes(bestSegment)) {
    throw new Error(
      `Extracted excerpt is not an exact substring of job ${job.document_id} description.`
    );
  }

  return bestSegment;
}

/**
 * Performs semantic similarity retrieval over all jobs in data/jobs.jsonl.
 * Returns the top three unique jobs ranked by cosine similarity with deterministic tie-breaking.
 */
export async function retrieveTopJobsForProfile(
  profile: ConfirmedProfile
): Promise<RetrievalResult> {
  const allJobs = getAllJobs();
  if (allJobs.length === 0) {
    throw new Error("No jobs found in dataset.");
  }

  const queryText = buildCandidateQueryText(profile);
  const config = getServerConfig();

  // Generate candidate query vector
  const queryVector = await embedText(queryText, "RETRIEVAL_QUERY");

  // Get job embeddings (cached or computed)
  const jobEmbeddings = await getJobsEmbeddings(allJobs);

  // Score all jobs with cosine similarity
  const scoredJobs = allJobs.map((job) => {
    const jobVector = jobEmbeddings[job.document_id];
    const score = jobVector ? cosineSimilarity(queryVector, jobVector) : 0;
    return {
      job,
      score,
    };
  });

  // Sort descending by similarity score, with deterministic tie-breaking on document_id
  scoredJobs.sort((a, b) => {
    const diff = b.score - a.score;
    if (Math.abs(diff) > 1e-6) {
      return diff;
    }
    return a.job.document_id.localeCompare(b.job.document_id);
  });

  // Take top 3 unique jobs
  const top3 = scoredJobs.slice(0, 3);
  const retrievedJobs: RetrievedJob[] = top3.map((entry, index) => {
    const excerpt = extractSupportingExcerpt(entry.job, queryText);
    return {
      rank: index + 1,
      document_id: entry.job.document_id,
      title: entry.job.title,
      location: entry.job.location,
      job_type: entry.job.job_type,
      similarity_score: Number(entry.score.toFixed(4)),
      supporting_excerpt: excerpt,
    };
  });

  const embeddingBackend = getEmbeddingBackend();

  return {
    query_text: queryText,
    model_used: config.GEMINI_EMBEDDING_MODEL,
    embedding_backend: embeddingBackend,
    retrieved_jobs: retrievedJobs,
    total_jobs_evaluated: allJobs.length,
  };
}
