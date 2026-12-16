import type { GeneratedCVDocument, CVAuditFinding } from "../types/cv.ts";

/**
 * Tracks which free-text parts of a tailored CV the candidate has edited, and how the
 * existing deterministic grounding audit (auditCVFactuality) classifies them.
 *
 * The audit is a conservative token/pattern check, not proof. Statuses are therefore worded
 * as "check found no unsupported terms", never as "verified". Nothing here changes the
 * confirmed profile, and none of this state is sent into the PDF.
 */
export type EditStatus =
  | "unchecked"          // edited since the last successful check
  | "no_issues_found"    // edited; the deterministic check found no unsupported terms
  | "unsupported"        // edited; the deterministic check flagged it
  | "kept_by_candidate"; // flagged, and the candidate explicitly chose to keep their wording

export interface EditRecord {
  key: string;
  original: string;
  current: string;
  status: EditStatus;
  reason?: string;
}

export type EditMap = Record<string, EditRecord>;

/** Stable keys survive reordering and removal of other items. */
export const editKey = {
  summary: () => "summary",
  bullet: (experienceFactId: string, bulletIndex: number) => `exp:${experienceFactId}:${bulletIndex}`,
  project: (projectFactId: string) => `proj:${projectFactId}`,
};

/** Reads the current text for a key from the CV, or undefined if the item no longer exists. */
export function textForKey(cv: GeneratedCVDocument, key: string): string | undefined {
  if (key === "summary") return cv.summary;
  const [kind, factId, index] = key.split(":");
  if (kind === "exp") return cv.experience.find((e) => e.fact_id === factId)?.bullets[Number(index)]?.text;
  if (kind === "proj") return cv.projects.find((p) => p.fact_id === factId)?.description;
  return undefined;
}

/** Records an edit. Returns the same map when the text is unchanged from the original. */
export function recordEdit(edits: EditMap, key: string, original: string, next: string): EditMap {
  const prior = edits[key];
  const base = prior?.original ?? original;
  if (next.trim() === base.trim()) {
    const { [key]: _removed, ...rest } = edits;
    return rest;
  }
  return { ...edits, [key]: { key, original: base, current: next, status: "unchecked" } };
}

const SECTION_FOR_KIND: Record<string, string> = {
  summary: "Professional Summary",
  exp: "Experience Bullet",
  proj: "Project Description",
};

/**
 * Applies deterministic audit findings to the edited items. Only "unchecked" items change:
 * an item the candidate explicitly kept stays kept unless its text changes again.
 */
export function applyAuditFindings(edits: EditMap, findings: CVAuditFinding[]): EditMap {
  const next: EditMap = {};
  for (const [key, record] of Object.entries(edits)) {
    if (record.status !== "unchecked") {
      next[key] = record;
      continue;
    }
    const section = SECTION_FOR_KIND[key.split(":")[0]];
    const finding = findings.find(
      (f) => f.section === section && f.claim_text.trim() === record.current.trim()
    );
    if (!finding) {
      // The audit did not report on this text (e.g. it was removed); leave it unchecked.
      next[key] = record;
    } else if (finding.status === "grounded") {
      next[key] = { ...record, status: "no_issues_found", reason: undefined };
    } else {
      next[key] = { ...record, status: "unsupported", reason: finding.reason || "Not supported by the confirmed profile." };
    }
  }
  return next;
}

export function keepWording(edits: EditMap, key: string): EditMap {
  const record = edits[key];
  if (!record || record.status !== "unsupported") return edits;
  return { ...edits, [key]: { ...record, status: "kept_by_candidate" } };
}

export interface EditSummary {
  edited: number;
  unchecked: number;
  unsupported: number;
  kept: number;
  /** True only when nothing was edited: the CV is exactly as generated from confirmed facts. */
  unedited: boolean;
  /** Export should ask once for acknowledgement while flagged edits are unresolved. */
  needsAcknowledgement: boolean;
}

export function summariseEdits(edits: EditMap): EditSummary {
  const records = Object.values(edits);
  const count = (s: EditStatus) => records.filter((r) => r.status === s).length;
  const unsupported = count("unsupported");
  return {
    edited: records.length,
    unchecked: count("unchecked"),
    unsupported,
    kept: count("kept_by_candidate"),
    unedited: records.length === 0,
    needsAcknowledgement: unsupported > 0,
  };
}

/** Drops records whose item was removed from the CV. */
export function pruneRemoved(edits: EditMap, cv: GeneratedCVDocument): EditMap {
  return Object.fromEntries(Object.entries(edits).filter(([key]) => textForKey(cv, key) !== undefined));
}
