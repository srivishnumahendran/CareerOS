import crypto from "node:crypto";
import {
  type AchievementFact,
  type CategoryCompleteness,
  type ConfirmedProfile,
  type ContactDetailsData,
  type EducationFact,
  ELIGIBLE_CONFIRMED_NONE_CATEGORIES,
  type EligibleConfirmedNoneCategory,
  type ExperienceFact,
  type JobGoalData,
  PROFILE_CATEGORIES,
  type ProfileCategory,
  type ProfileCompletenessReport,
  type ProfileDraft,
  type ProjectFact,
  type SkillFact,
  type TurnType,
  type UserProfileSession,
  type UserTurn,
} from "../types/profile.ts";
import type { ProposedProfileExtraction } from "../types/extraction.ts";

/**
 * In-memory store for isolated multi-user profile sessions.
 * Maps user_id -> UserProfileSession.
 * Completely independent per user; never shared.
 */
const sessionStore = new Map<string, UserProfileSession>();

/**
 * Deep clone helper to prevent accidental mutation of stored state.
 */
function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Deep freeze helper to guarantee immutability on returned snapshots.
 */
function deepFreeze<T extends object>(obj: T): Readonly<T> {
  Object.freeze(obj);
  for (const key of Object.keys(obj) as Array<keyof T>) {
    const value = obj[key];
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      deepFreeze(value as object);
    }
  }
  return obj;
}

/**
 * Validates that an email string adheres to basic email format.
 */
function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * Initializes an empty ProfileDraft where all categories begin as "unknown".
 * An empty array alone is NEVER interpreted as confirmed_none.
 */
export function createEmptyProfileDraft(userId: string): ProfileDraft {
  const now = new Date().toISOString();
  return {
    user_id: userId,
    created_at: now,
    updated_at: now,
    contact_details: {
      status: "unknown",
      source_turn_ids: [],
    },
    education: {
      status: "unknown",
      items: [],
    },
    skills: {
      status: "unknown",
      items: [],
    },
    experience: {
      status: "unknown",
      items: [],
    },
    projects: {
      status: "unknown",
      items: [],
    },
    achievements: {
      status: "unknown",
      items: [],
    },
    job_goal: {
      status: "unknown",
      source_turn_ids: [],
    },
  };
}

/**
 * Deterministic Completeness Evaluation Function.
 * Evaluates whether all seven required profile categories are resolved.
 */
export function calculateProfileCompleteness(
  draft: ProfileDraft
): ProfileCompletenessReport {
  const categories: Record<string, CategoryCompleteness> = {};
  const unresolved_categories: ProfileCategory[] = [];
  const reasons: Record<string, string | undefined> = {};

  // 1. CONTACT DETAILS
  // Complete only if provided, with non-empty name and valid email.
  // Phone, location, and links are optional.
  const cd = draft.contact_details;
  if (cd.status === "unknown") {
    categories.contact_details = {
      resolved: false,
      status: "unknown",
      reason: "Contact details have not yet been provided.",
    };
    unresolved_categories.push("contact_details");
    reasons.contact_details = "Contact details have not yet been provided.";
  } else if (!cd.data?.name || cd.data.name.trim().length === 0) {
    categories.contact_details = {
      resolved: false,
      status: "provided",
      reason: "Name is missing or empty in contact details.",
    };
    unresolved_categories.push("contact_details");
    reasons.contact_details = "Name is missing or empty in contact details.";
  } else if (!cd.data?.email || !isValidEmail(cd.data.email)) {
    categories.contact_details = {
      resolved: false,
      status: "provided",
      reason: "A valid email address is required in contact details.",
    };
    unresolved_categories.push("contact_details");
    reasons.contact_details = "A valid email address is required in contact details.";
  } else {
    categories.contact_details = {
      resolved: true,
      status: "provided",
    };
  }

  // Helper for list-based sections that permit confirmed_none
  function checkListCategory(
    category: EligibleConfirmedNoneCategory,
    section: { status: "unknown" | "provided" | "confirmed_none"; items: unknown[] },
    label: string
  ) {
    if (section.status === "unknown") {
      categories[category] = {
        resolved: false,
        status: "unknown",
        reason: `${label} status is unknown. Information or explicit confirmation of absence is required.`,
      };
      unresolved_categories.push(category);
      reasons[category] = `${label} status is unknown. Information or explicit confirmation of absence is required.`;
    } else if (section.status === "confirmed_none") {
      categories[category] = {
        resolved: true,
        status: "confirmed_none",
      };
    } else if (section.status === "provided") {
      if (section.items.length === 0) {
        categories[category] = {
          resolved: false,
          status: "provided",
          reason: `${label} section is marked provided but contains 0 items. At least one item or explicit confirmation of absence is required.`,
        };
        unresolved_categories.push(category);
        reasons[category] = `${label} section is marked provided but contains 0 items.`;
      } else {
        categories[category] = {
          resolved: true,
          status: "provided",
        };
      }
    }
  }

  // 2. EDUCATION
  checkListCategory("education", draft.education, "Education");

  // 3. SKILLS
  checkListCategory("skills", draft.skills, "Skills");

  // 4. EXPERIENCE
  checkListCategory("experience", draft.experience, "Experience");

  // 5. PROJECTS
  checkListCategory("projects", draft.projects, "Projects");

  // 6. ACHIEVEMENTS
  checkListCategory("achievements", draft.achievements, "Achievements");

  // 7. JOB GOAL
  // Complete only if provided and primary target role/goal is non-empty.
  const jg = draft.job_goal;
  if (jg.status === "unknown") {
    categories.job_goal = {
      resolved: false,
      status: "unknown",
      reason: "Job goal has not yet been established.",
    };
    unresolved_categories.push("job_goal");
    reasons.job_goal = "Job goal has not yet been established.";
  } else if (!jg.data?.primary_goal || jg.data.primary_goal.trim().length === 0) {
    categories.job_goal = {
      resolved: false,
      status: "provided",
      reason: "Primary target role or career goal is missing or empty.",
    };
    unresolved_categories.push("job_goal");
    reasons.job_goal = "Primary target role or career goal is missing or empty.";
  } else {
    categories.job_goal = {
      resolved: true,
      status: "provided",
    };
  }

  return {
    complete: unresolved_categories.length === 0,
    categories,
    unresolved_categories,
    reasons,
  };
}

/**
 * Computes a deterministic SHA-256 hash representing canonical confirmed factual content.
 * Volatile fields such as confirmed_at are strictly excluded.
 */
export function calculateProfileHash(content: {
  user_id: string;
  contact_details: ProfileDraft["contact_details"];
  education: ProfileDraft["education"];
  skills: ProfileDraft["skills"];
  experience: ProfileDraft["experience"];
  projects: ProfileDraft["projects"];
  achievements: ProfileDraft["achievements"];
  job_goal: ProfileDraft["job_goal"];
}): string {
  // Canonical serialization: keys sorted deterministically
  function canonicalize(val: unknown): unknown {
    if (val === null || typeof val !== "object") {
      return val;
    }
    if (Array.isArray(val)) {
      return val.map(canonicalize);
    }
    const sortedObj: Record<string, unknown> = {};
    for (const key of Object.keys(val as Record<string, unknown>).sort()) {
      sortedObj[key] = canonicalize((val as Record<string, unknown>)[key]);
    }
    return sortedObj;
  }

  const factualPayload = {
    user_id: content.user_id,
    contact_details: content.contact_details,
    education: content.education,
    skills: content.skills,
    experience: content.experience,
    projects: content.projects,
    achievements: content.achievements,
    job_goal: content.job_goal,
  };

  const canonicalJson = JSON.stringify(canonicalize(factualPayload));
  return crypto.createHash("sha256").update(canonicalJson).digest("hex");
}

/**
 * Profile State Service Operations
 */

/**
 * Creates a new, isolated user profile session.
 */
export function createUserSession(): UserProfileSession {
  const userId = `user_${crypto.randomUUID()}`;
  const session: UserProfileSession = {
    user_id: userId,
    turns: [],
    draft: createEmptyProfileDraft(userId),
    confirmed_profile: null,
    is_locked: false,
    initial_profile_review_accepted: false,
  };
  sessionStore.set(userId, session);
  return deepClone(session);
}

/**
 * Retrieves a user session by user_id. Returns undefined if not found.
 */
export function getUserSession(userId: string): UserProfileSession | undefined {
  const session = sessionStore.get(userId);
  return session ? deepClone(session) : undefined;
}

/**
 * Internal helper to retrieve the mutable session or throw a clean descriptive error.
 */
function getSessionOrThrow(userId: string): UserProfileSession {
  const session = sessionStore.get(userId);
  if (!session) {
    throw new Error(`User session not found for userId: "${userId}"`);
  }
  if (session.is_locked) {
    throw new Error(
      `User profile for "${userId}" is locked and cannot be mutated.`
    );
  }
  return session;
}

/**
 * Validates that all provided turn IDs exist within the user's session.
 */
function validateSourceTurns(session: UserProfileSession, turnIds: string[]) {
  if (!turnIds || turnIds.length === 0) {
    throw new Error("At least one source_turn_id is required for provenance.");
  }
  const sessionTurnIds = new Set(session.turns.map((t) => t.turn_id));
  for (const tid of turnIds) {
    if (!sessionTurnIds.has(tid)) {
      throw new Error(
        `Invalid source_turn_id "${tid}": turn does not exist in user session "${session.user_id}".`
      );
    }
  }
}

/**
 * Adds a user turn to the user session.
 */
export function addUserTurn(
  userId: string,
  turnType: TurnType,
  rawText: string
): UserTurn {
  const session = getSessionOrThrow(userId);
  if (!rawText || rawText.trim().length === 0) {
    throw new Error("raw_text cannot be empty in user turn.");
  }

  const turnId = `turn_${session.turns.length + 1}_${crypto.randomBytes(4).toString("hex")}`;
  const turn: UserTurn = {
    turn_id: turnId,
    user_id: userId,
    turn_type: turnType,
    raw_text: rawText.trim(),
    timestamp: new Date().toISOString(),
  };

  session.turns.push(turn);
  return deepClone(turn);
}

/**
 * Retrieves the current ProfileDraft for a user.
 */
export function getProfileDraft(userId: string): ProfileDraft {
  const session = sessionStore.get(userId);
  if (!session) {
    throw new Error(`User session not found for userId: "${userId}"`);
  }
  return deepClone(session.draft);
}

/**
 * Sets or merges Contact Details for a user profile.
 * Preserves partial contact information across multi-turn intake.
 * Accumulates source_turn_ids and preserves stable fact_id.
 */
export function setContactDetails(
  userId: string,
  sourceTurnIds: string[],
  data: Partial<ContactDetailsData>
): ProfileDraft {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, sourceTurnIds);

  const hasAnyField =
    (data.name !== undefined && data.name.trim().length > 0) ||
    (data.email !== undefined && data.email.trim().length > 0) ||
    (data.phone !== undefined && data.phone.trim().length > 0) ||
    (data.location !== undefined && data.location.trim().length > 0) ||
    (data.links !== undefined && data.links.length > 0);

  if (!hasAnyField) {
    throw new Error("Contact details update requires at least one field to be supplied.");
  }

  // Reject malformed explicit non-empty email
  if (data.email !== undefined && data.email !== null) {
    if (data.email.trim().length === 0 || !isValidEmail(data.email)) {
      throw new Error(`Invalid email address format: "${data.email}".`);
    }
  }

  const existingSection = session.draft.contact_details;
  const existingData = existingSection.data || {};
  const factId =
    existingSection.fact_id ||
    existingData.fact_id ||
    `fact_contact_${crypto.randomBytes(4).toString("hex")}`;

  const mergedName =
    data.name !== undefined && data.name.trim().length > 0
      ? data.name.trim()
      : existingData.name;

  const mergedEmail =
    data.email !== undefined && data.email.trim().length > 0
      ? data.email.trim()
      : existingData.email;

  const mergedPhone =
    data.phone !== undefined
      ? data.phone.trim().length > 0
        ? data.phone.trim()
        : undefined
      : existingData.phone;

  const mergedLocation =
    data.location !== undefined
      ? data.location.trim().length > 0
        ? data.location.trim()
        : undefined
      : existingData.location;

  let mergedLinks = existingData.links;
  if (data.links !== undefined) {
    const cleaned = data.links.map((l) => l.trim()).filter((l) => l.length > 0);
    if (existingData.links) {
      const combined = [...existingData.links];
      for (const l of cleaned) {
        if (!combined.includes(l)) combined.push(l);
      }
      mergedLinks = combined;
    } else {
      mergedLinks = cleaned.length > 0 ? cleaned : undefined;
    }
  }

  const combinedTurns = Array.from(
    new Set([...existingSection.source_turn_ids, ...sourceTurnIds])
  );

  const mergedData: ContactDetailsData = {
    fact_id: factId,
    name: mergedName,
    email: mergedEmail,
    phone: mergedPhone,
    location: mergedLocation,
    links: mergedLinks,
  };

  session.draft.contact_details = {
    status: "provided",
    fact_id: factId,
    data: mergedData,
    source_turn_ids: combinedTurns,
  };
  session.draft.updated_at = new Date().toISOString();

  return deepClone(session.draft);
}

/**
 * Adds an Education Fact item.
 */
export function addEducationFact(
  userId: string,
  sourceTurnIds: string[],
  data: {
    qualification: string;
    institution: string;
    location?: string;
    dates?: string;
    details?: string;
  }
): EducationFact {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, sourceTurnIds);

  if (!data.qualification || data.qualification.trim().length === 0) {
    throw new Error("qualification is required for education fact.");
  }
  if (!data.institution || data.institution.trim().length === 0) {
    throw new Error("institution is required for education fact.");
  }

  const factId = `fact_edu_${crypto.randomBytes(4).toString("hex")}`;
  const fact: EducationFact = {
    fact_id: factId,
    qualification: data.qualification.trim(),
    institution: data.institution.trim(),
    location: data.location?.trim() || undefined,
    dates: data.dates?.trim() || undefined,
    details: data.details?.trim() || undefined,
    source_turn_ids: Array.from(new Set(sourceTurnIds)),
  };

  // If section was confirmed_none, transition back to provided and clear confirmed_none_turn_id
  session.draft.education.status = "provided";
  session.draft.education.confirmed_none_turn_id = undefined;
  session.draft.education.items.push(fact);
  session.draft.updated_at = new Date().toISOString();

  return deepClone(fact);
}

/**
 * Adds a Skill Fact item.
 */
export function addSkillFact(
  userId: string,
  sourceTurnIds: string[],
  name: string
): SkillFact {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, sourceTurnIds);

  if (!name || name.trim().length === 0) {
    throw new Error("skill name is required.");
  }

  const factId = `fact_skill_${crypto.randomBytes(4).toString("hex")}`;
  const fact: SkillFact = {
    fact_id: factId,
    name: name.trim(),
    source_turn_ids: Array.from(new Set(sourceTurnIds)),
  };

  session.draft.skills.status = "provided";
  session.draft.skills.confirmed_none_turn_id = undefined;
  session.draft.skills.items.push(fact);
  session.draft.updated_at = new Date().toISOString();

  return deepClone(fact);
}

/**
 * Adds an Experience Fact item.
 */
export function addExperienceFact(
  userId: string,
  sourceTurnIds: string[],
  data: {
    role: string;
    organisation: string;
    type?: string;
    dates?: string;
    description: string;
  }
): ExperienceFact {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, sourceTurnIds);

  if (!data.role || data.role.trim().length === 0) {
    throw new Error("role is required for experience fact.");
  }
  if (!data.organisation || data.organisation.trim().length === 0) {
    throw new Error("organisation is required for experience fact.");
  }
  if (!data.description || data.description.trim().length === 0) {
    throw new Error("description is required for experience fact.");
  }

  const factId = `fact_exp_${crypto.randomBytes(4).toString("hex")}`;
  const fact: ExperienceFact = {
    fact_id: factId,
    role: data.role.trim(),
    organisation: data.organisation.trim(),
    type: data.type?.trim() || undefined,
    dates: data.dates?.trim() || undefined,
    description: data.description.trim(),
    source_turn_ids: Array.from(new Set(sourceTurnIds)),
  };

  session.draft.experience.status = "provided";
  session.draft.experience.confirmed_none_turn_id = undefined;
  session.draft.experience.items.push(fact);
  session.draft.updated_at = new Date().toISOString();

  return deepClone(fact);
}

/**
 * Adds a Project Fact item.
 */
export function addProjectFact(
  userId: string,
  sourceTurnIds: string[],
  data: {
    title: string;
    context?: string;
    description: string;
    technologies?: string[];
  }
): ProjectFact {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, sourceTurnIds);

  if (!data.title || data.title.trim().length === 0) {
    throw new Error("title is required for project fact.");
  }
  if (!data.description || data.description.trim().length === 0) {
    throw new Error("description is required for project fact.");
  }

  const factId = `fact_proj_${crypto.randomBytes(4).toString("hex")}`;
  const fact: ProjectFact = {
    fact_id: factId,
    title: data.title.trim(),
    context: data.context?.trim() || undefined,
    description: data.description.trim(),
    technologies: data.technologies ? data.technologies.map((t) => t.trim()) : undefined,
    source_turn_ids: Array.from(new Set(sourceTurnIds)),
  };

  session.draft.projects.status = "provided";
  session.draft.projects.confirmed_none_turn_id = undefined;
  session.draft.projects.items.push(fact);
  session.draft.updated_at = new Date().toISOString();

  return deepClone(fact);
}

/**
 * Adds an Achievement Fact item.
 */
export function addAchievementFact(
  userId: string,
  sourceTurnIds: string[],
  data: {
    title: string;
    context?: string;
  }
): AchievementFact {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, sourceTurnIds);

  if (!data.title || data.title.trim().length === 0) {
    throw new Error("title is required for achievement fact.");
  }

  const factId = `fact_ach_${crypto.randomBytes(4).toString("hex")}`;
  const fact: AchievementFact = {
    fact_id: factId,
    title: data.title.trim(),
    context: data.context?.trim() || undefined,
    source_turn_ids: Array.from(new Set(sourceTurnIds)),
  };

  session.draft.achievements.status = "provided";
  session.draft.achievements.confirmed_none_turn_id = undefined;
  session.draft.achievements.items.push(fact);
  session.draft.updated_at = new Date().toISOString();

  return deepClone(fact);
}

/**
 * Sets or merges Job Goal for a user profile.
 * Preserves partial job-goal information (e.g. supporting_preferences before primary_goal).
 * Accumulates source_turn_ids and preserves stable fact_id.
 */
export function setJobGoal(
  userId: string,
  sourceTurnIds: string[],
  data: Partial<JobGoalData>
): ProfileDraft {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, sourceTurnIds);

  const hasGoal =
    data.primary_goal !== undefined && data.primary_goal.trim().length > 0;
  const hasPrefs =
    data.supporting_preferences !== undefined &&
    data.supporting_preferences.length > 0;

  if (!hasGoal && !hasPrefs) {
    throw new Error(
      "Job goal update requires at least a primary_goal or supporting_preferences."
    );
  }

  const existingSection = session.draft.job_goal;
  const existingData = existingSection.data || {};
  const factId =
    existingSection.fact_id ||
    existingData.fact_id ||
    `fact_goal_${crypto.randomBytes(4).toString("hex")}`;

  const mergedPrimaryGoal =
    data.primary_goal !== undefined && data.primary_goal.trim().length > 0
      ? data.primary_goal.trim()
      : existingData.primary_goal;

  let mergedPreferences: string[] | undefined = existingData.supporting_preferences;
  if (data.supporting_preferences !== undefined) {
    const cleaned = data.supporting_preferences
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (existingData.supporting_preferences) {
      const combined = [...existingData.supporting_preferences];
      for (const p of cleaned) {
        if (!combined.includes(p)) combined.push(p);
      }
      mergedPreferences = combined;
    } else {
      mergedPreferences = cleaned.length > 0 ? cleaned : undefined;
    }
  }

  const combinedTurns = Array.from(
    new Set([...existingSection.source_turn_ids, ...sourceTurnIds])
  );

  const mergedData: JobGoalData = {
    fact_id: factId,
    primary_goal: mergedPrimaryGoal,
    supporting_preferences: mergedPreferences,
  };

  session.draft.job_goal = {
    status: "provided",
    fact_id: factId,
    data: mergedData,
    source_turn_ids: combinedTurns,
  };
  session.draft.updated_at = new Date().toISOString();

  return deepClone(session.draft);
}

/**
 * Explicitly marks an eligible section as confirmed_none, backed by a user turn.
 * Contact details and job goal are rejected.
 * Contradiction protection: If the section already contains confirmed facts,
 * the operation is rejected to prevent silent data erasure.
 */
export function markSectionConfirmedNone(
  userId: string,
  sectionName: string,
  sourceTurnId: string
): ProfileDraft {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, [sourceTurnId]);

  if (sectionName === "contact_details") {
    throw new Error(
      "Contact details cannot be marked as confirmed_none. A valid profile requires contact identity."
    );
  }
  if (sectionName === "job_goal") {
    throw new Error(
      "Job goal cannot be marked as confirmed_none. A tailored CV requires a primary target role."
    );
  }

  if (
    !ELIGIBLE_CONFIRMED_NONE_CATEGORIES.includes(
      sectionName as EligibleConfirmedNoneCategory
    )
  ) {
    throw new Error(
      `Unsupported section "${sectionName}". Only eligible sections [${ELIGIBLE_CONFIRMED_NONE_CATEGORIES.join(", ")}] can be confirmed none.`
    );
  }

  const category = sectionName as EligibleConfirmedNoneCategory;

  // Contradiction protection: Never silently erase existing confirmed facts
  const currentItems = session.draft[category].items;
  if (currentItems && currentItems.length > 0) {
    throw new Error(
      `Cannot mark section "${category}" as confirmed_none because it already contains ${currentItems.length} confirmed fact(s). Existing facts cannot be silently overwritten.`
    );
  }

  switch (category) {
    case "education":
      session.draft.education = {
        status: "confirmed_none",
        items: [],
        confirmed_none_turn_id: sourceTurnId,
      };
      break;
    case "skills":
      session.draft.skills = {
        status: "confirmed_none",
        items: [],
        confirmed_none_turn_id: sourceTurnId,
      };
      break;
    case "experience":
      session.draft.experience = {
        status: "confirmed_none",
        items: [],
        confirmed_none_turn_id: sourceTurnId,
      };
      break;
    case "projects":
      session.draft.projects = {
        status: "confirmed_none",
        items: [],
        confirmed_none_turn_id: sourceTurnId,
      };
      break;
    case "achievements":
      session.draft.achievements = {
        status: "confirmed_none",
        items: [],
        confirmed_none_turn_id: sourceTurnId,
      };
      break;
  }

  session.draft.updated_at = new Date().toISOString();
  return deepClone(session.draft);
}

/**
 * Checks completeness for a user session's profile draft.
 */
export function checkProfileCompleteness(
  userId: string
): ProfileCompletenessReport {
  const session = sessionStore.get(userId);
  if (!session) {
    throw new Error(`User session not found for userId: "${userId}"`);
  }
  return calculateProfileCompleteness(session.draft);
}

/**
 * Confirms and locks a complete profile snapshot.
 * Rejects confirmation if incomplete.
 */
export function confirmProfile(userId: string): Readonly<ConfirmedProfile> {
  const session = sessionStore.get(userId);
  if (!session) {
    throw new Error(`User session not found for userId: "${userId}"`);
  }
  if (session.is_locked && session.confirmed_profile) {
    return deepFreeze(deepClone(session.confirmed_profile));
  }

  const report = calculateProfileCompleteness(session.draft);
  if (!report.complete) {
    const unresolvedList = report.unresolved_categories
      .map((c) => `${c}: ${report.reasons[c] || "unresolved"}`)
      .join("; ");
    throw new Error(
      `Cannot confirm incomplete profile for user "${userId}". Unresolved categories: [${unresolvedList}]`
    );
  }

  const confirmedAt = new Date().toISOString();
  const profileHash = calculateProfileHash(session.draft);

  const confirmedProfile: ConfirmedProfile = {
    user_id: session.draft.user_id,
    confirmed_at: confirmedAt,
    profile_hash: profileHash,
    contact_details: deepClone(session.draft.contact_details),
    education: deepClone(session.draft.education),
    skills: deepClone(session.draft.skills),
    experience: deepClone(session.draft.experience),
    projects: deepClone(session.draft.projects),
    achievements: deepClone(session.draft.achievements),
    job_goal: deepClone(session.draft.job_goal),
  };

  session.confirmed_profile = confirmedProfile;
  session.is_locked = true;

  return deepFreeze(deepClone(confirmedProfile));
}

/**
 * Retrieves the ConfirmedProfile if locked, or undefined.
 * Returns a deep clone / frozen object so callers cannot mutate internal snapshot.
 */
export function getConfirmedProfile(
  userId: string
): Readonly<ConfirmedProfile> | undefined {
  const session = sessionStore.get(userId);
  if (!session || !session.confirmed_profile) {
    return undefined;
  }
  return deepFreeze(deepClone(session.confirmed_profile));
}

/**
 * Clears all in-memory profile sessions (primarily used in automated test teardown).
 */
export function clearAllSessions(): void {
  sessionStore.clear();
}

/**
 * Accepts initial profile review without locking or confirming the profile.
 * Records initial_profile_review_accepted = true and returns the completeness report.
 */
export function acceptInitialProfileReview(userId: string): {
  draft: ProfileDraft;
  report: ProfileCompletenessReport;
} {
  const session = getSessionOrThrow(userId);
  const report = calculateProfileCompleteness(session.draft);
  session.initial_profile_review_accepted = true;
  session.draft.updated_at = new Date().toISOString();
  return {
    draft: deepClone(session.draft),
    report,
  };
}

/**
 * Removes a factual item from an eligible section.
 * Backed by a correction source turn.
 * If all items in the section are removed, the section status reverts to "unknown".
 */
export function removeFact(
  userId: string,
  section: EligibleConfirmedNoneCategory,
  factId: string,
  sourceTurnId: string
): ProfileDraft {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, [sourceTurnId]);

  if (!ELIGIBLE_CONFIRMED_NONE_CATEGORIES.includes(section)) {
    throw new Error(`Section "${section}" is not an eligible fact-item section.`);
  }

  const items = session.draft[section].items as Array<{ fact_id: string }>;
  const index = items.findIndex((it) => it.fact_id === factId);
  if (index === -1) {
    throw new Error(`Fact with id "${factId}" not found in section "${section}".`);
  }

  items.splice(index, 1);
  if (items.length === 0) {
    session.draft[section].status = "unknown";
    session.draft[section].confirmed_none_turn_id = undefined;
  }
  session.draft.updated_at = new Date().toISOString();
  return deepClone(session.draft);
}

/**
 * Updates an existing factual item in an eligible section.
 * Supersedes the fact and links the new correction turn to provenance.
 */
export function updateFact(
  userId: string,
  section: EligibleConfirmedNoneCategory,
  factId: string,
  sourceTurnId: string,
  updatedData: Record<string, any>
): ProfileDraft {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, [sourceTurnId]);

  if (!ELIGIBLE_CONFIRMED_NONE_CATEGORIES.includes(section)) {
    throw new Error(`Section "${section}" is not an eligible fact-item section.`);
  }

  const items = session.draft[section].items as Array<any>;
  const index = items.findIndex((it) => it.fact_id === factId);
  if (index === -1) {
    throw new Error(`Fact with id "${factId}" not found in section "${section}".`);
  }

  const existingFact = items[index];
  const sourceTurns = Array.from(
    new Set([...existingFact.source_turn_ids, sourceTurnId])
  );

  if (section === "skills") {
    if (!updatedData.name || updatedData.name.trim().length === 0) {
      throw new Error("skill name cannot be empty.");
    }
    items[index] = {
      ...existingFact,
      name: updatedData.name.trim(),
      source_turn_ids: sourceTurns,
    };
  } else if (section === "education") {
    if (!updatedData.qualification?.trim() || !updatedData.institution?.trim()) {
      throw new Error("qualification and institution are required for education.");
    }
    items[index] = {
      ...existingFact,
      qualification: updatedData.qualification.trim(),
      institution: updatedData.institution.trim(),
      location: updatedData.location?.trim() || undefined,
      dates: updatedData.dates?.trim() || undefined,
      details: updatedData.details?.trim() || undefined,
      source_turn_ids: sourceTurns,
    };
  } else if (section === "experience") {
    if (!updatedData.role?.trim() || !updatedData.organisation?.trim()) {
      throw new Error("role and organisation are required for experience.");
    }
    items[index] = {
      ...existingFact,
      role: updatedData.role.trim(),
      organisation: updatedData.organisation.trim(),
      type: updatedData.type?.trim() || undefined,
      dates: updatedData.dates?.trim() || undefined,
      description: updatedData.description?.trim() || existingFact.description,
      source_turn_ids: sourceTurns,
    };
  } else if (section === "projects") {
    if (!updatedData.title?.trim()) {
      throw new Error("title is required for project.");
    }
    items[index] = {
      ...existingFact,
      title: updatedData.title.trim(),
      context: updatedData.context?.trim() || undefined,
      description: updatedData.description?.trim() || existingFact.description,
      technologies: updatedData.technologies || existingFact.technologies,
      source_turn_ids: sourceTurns,
    };
  } else if (section === "achievements") {
    if (!updatedData.title?.trim()) {
      throw new Error("title is required for achievement.");
    }
    items[index] = {
      ...existingFact,
      title: updatedData.title.trim(),
      context: updatedData.context?.trim() || undefined,
      source_turn_ids: sourceTurns,
    };
  }

  session.draft.updated_at = new Date().toISOString();
  return deepClone(session.draft);
}

/**
 * Applies validated extracted facts from a natural-language introduction.
 * Enforces deduplication across repeated runs/retries from the same introduction.
 * Uses the introduction turn as provenance for all generated facts.
 */
export function applyExtractedFacts(
  userId: string,
  turnId: string,
  extraction: ProposedProfileExtraction
): ProfileDraft {
  const session = getSessionOrThrow(userId);
  validateSourceTurns(session, [turnId]);

  // 1. Contact Details
  if (extraction.contact_details) {
    const cd = extraction.contact_details;
    const hasAnyField =
      (cd.name && cd.name.trim().length > 0) ||
      (cd.email && cd.email.trim().length > 0) ||
      (cd.phone && cd.phone.trim().length > 0) ||
      (cd.location && cd.location.trim().length > 0) ||
      (cd.links && cd.links.length > 0);

    if (hasAnyField) {
      setContactDetails(userId, [turnId], {
        name: cd.name,
        email: cd.email,
        phone: cd.phone,
        location: cd.location,
        links: cd.links,
      });
    }
  }

  // 2. Education (with deduplication on qualification + institution)
  if (extraction.education && extraction.education.length > 0) {
    for (const edu of extraction.education) {
      const isDuplicate = session.draft.education.items.some(
        (existing) =>
          existing.qualification.trim().toLowerCase() ===
            edu.qualification.trim().toLowerCase() &&
          existing.institution.trim().toLowerCase() ===
            edu.institution.trim().toLowerCase()
      );
      if (!isDuplicate) {
        addEducationFact(userId, [turnId], {
          qualification: edu.qualification,
          institution: edu.institution,
          location: edu.location,
          dates: edu.dates,
          details: edu.details,
        });
      }
    }
  }

  // 3. Skills (with deduplication on skill name)
  if (extraction.skills && extraction.skills.length > 0) {
    for (const skill of extraction.skills) {
      const isDuplicate = session.draft.skills.items.some(
        (existing) =>
          existing.name.trim().toLowerCase() === skill.name.trim().toLowerCase()
      );
      if (!isDuplicate) {
        addSkillFact(userId, [turnId], skill.name);
      }
    }
  }

  // 4. Experience (with deduplication on role + organisation)
  if (extraction.experience && extraction.experience.length > 0) {
    for (const exp of extraction.experience) {
      const isDuplicate = session.draft.experience.items.some(
        (existing) =>
          existing.role.trim().toLowerCase() === exp.role.trim().toLowerCase() &&
          existing.organisation.trim().toLowerCase() ===
            exp.organisation.trim().toLowerCase()
      );
      if (!isDuplicate) {
        addExperienceFact(userId, [turnId], {
          role: exp.role,
          organisation: exp.organisation,
          type: exp.type,
          dates: exp.dates,
          description: exp.description || `Role: ${exp.role} at ${exp.organisation}`,
        });
      }
    }
  }

  // 5. Projects (with deduplication on title)
  if (extraction.projects && extraction.projects.length > 0) {
    for (const proj of extraction.projects) {
      const isDuplicate = session.draft.projects.items.some(
        (existing) =>
          existing.title.trim().toLowerCase() === proj.title.trim().toLowerCase()
      );
      if (!isDuplicate) {
        addProjectFact(userId, [turnId], {
          title: proj.title,
          context: proj.context,
          description: proj.description || proj.title,
          technologies: proj.technologies,
        });
      }
    }
  }

  // 6. Achievements (with deduplication on title)
  if (extraction.achievements && extraction.achievements.length > 0) {
    for (const ach of extraction.achievements) {
      const isDuplicate = session.draft.achievements.items.some(
        (existing) =>
          existing.title.trim().toLowerCase() === ach.title.trim().toLowerCase()
      );
      if (!isDuplicate) {
        addAchievementFact(userId, [turnId], {
          title: ach.title,
          context: ach.context,
        });
      }
    }
  }

  // 7. Job Goal
  if (extraction.job_goal) {
    const jg = extraction.job_goal;
    const hasGoal = jg.primary_goal && jg.primary_goal.trim().length > 0;
    const hasPrefs =
      jg.supporting_preferences && jg.supporting_preferences.length > 0;

    if (hasGoal || hasPrefs) {
      setJobGoal(userId, [turnId], {
        primary_goal: jg.primary_goal,
        supporting_preferences: jg.supporting_preferences,
      });
    }
  }

  // 8. Confirmed Absence
  if (extraction.confirmed_absence && extraction.confirmed_absence.length > 0) {
    for (const category of extraction.confirmed_absence) {
      if (ELIGIBLE_CONFIRMED_NONE_CATEGORIES.includes(category)) {
        // Only mark if currently empty to respect contradiction safeguards
        const currentItems = session.draft[category].items;
        if (!currentItems || currentItems.length === 0) {
          markSectionConfirmedNone(userId, category, turnId);
        }
      }
    }
  }

  return deepClone(session.draft);
}
