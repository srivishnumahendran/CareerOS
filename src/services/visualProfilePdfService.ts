import { jsPDF } from "jspdf";
import type { ConfirmedProfile } from "../types/profile.ts";
import type { ProfileDesign, ProfileStyle, SectionId } from "./profileDesignService.ts";
import type { PdfEvidenceItem } from "./evidenceSummaryService.ts";
import { capitaliseFirst } from "./pdfExportService.ts";

/** Internal placeholders such as "unknown" or "absent/unknown" must never be printed on a profile. */
export function cleanContactValue(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const t = value.trim();
  if (!t) return undefined;
  if (/^(absent|unknown|none|null|undefined|not provided|n\/a|na)(\s*[\/,]\s*(absent|unknown|none|not provided|n\/a))*$/i.test(t)) return undefined;
  return t;
}

/** Contact line: email, phone, location. Drops placeholders, repeats, and any value equal to the candidate's name. */
export function contactLine(
  contact: { name?: unknown; email?: unknown; phone?: unknown; location?: unknown } | null | undefined,
  separator = " | ",
): string {
  const name = typeof contact?.name === "string" ? contact.name.trim().toLowerCase() : "";
  return [contact?.email, contact?.phone, contact?.location]
    .map(cleanContactValue)
    .filter((v): v is string => Boolean(v))
    .filter((v, i, all) => v.toLowerCase() !== name && all.indexOf(v) === i)
    .join(separator);
}

/** Removes a line when a longer line already starts with it (e.g. "CV Builder web app" vs "CV Builder web app: ..."). */
export function dropDuplicateLines(lines: string[]): string[] {
  const norm = (s: string) => s.trim().toLowerCase();
  return lines.filter((line, i) =>
    !lines.some((other, j) => {
      if (i === j) return false;
      const a = norm(line);
      const b = norm(other);
      return b.length > a.length && b.startsWith(a);
    }) && lines.findIndex((l) => norm(l) === norm(line)) === i,
  );
}

export const STYLE_COLOURS: Record<ProfileStyle, string> = {
  Modern: "#2563eb",
  Classic: "#334155",
  Creative: "#7c3aed",
};

export const DEFAULT_ORDER: SectionId[] = ["skills", "experience", "projects", "education", "achievements", "evidence"];

const TITLES: Record<SectionId, string> = {
  skills: "Skills",
  experience: "Experience",
  projects: "Projects",
  education: "Education",
  achievements: "Achievements",
  evidence: "Project Evidence",
};

/** Skills with the AI-highlighted ones first (order otherwise unchanged). */
export function orderSkills(skills: string[], highlights: string[] = []): string[] {
  const hi = skills.filter((s) => highlights.includes(s));
  return [...hi, ...skills.filter((s) => !highlights.includes(s))];
}

export function sectionLines(
  profile: ConfirmedProfile,
  evidence: PdfEvidenceItem[],
  highlights: string[] = [],
): Record<SectionId, string[]> {
  const skills = orderSkills(profile.skills.items.map((i) => i.name), highlights);
  return {
    skills: skills.length ? [skills.join(", ")] : [],
    experience: profile.experience.items.map((i) => [capitaliseFirst(i.role), i.organisation, i.dates, i.description].filter(Boolean).join(" | ")),
    projects: dropDuplicateLines(profile.projects.items.map((i) => [i.title, i.description].filter(Boolean).join(": "))),
    education: profile.education.items.map((i) => [i.qualification, i.institution, i.dates].filter(Boolean).join(" | ")),
    achievements: profile.achievements.items.map((i) => [i.title, i.context].filter(Boolean).join(": ")),
    evidence: evidence.map((e) => `${e.filename}: ${e.caption}`),
  };
}

export interface VisualPdfResult { ok: boolean; pdf?: jsPDF; filename?: string; error?: string }

/** One-page visual profile PDF. Pure function so it can be tested without a browser. */
export function buildVisualProfilePdf(
  profile: ConfirmedProfile,
  style: ProfileStyle,
  design: ProfileDesign | null,
  evidence: PdfEvidenceItem[] = [],
): VisualPdfResult {
  const pdf = new jsPDF();
  const contact = profile.contact_details.data;
  const font = style === "Classic" ? "times" : "helvetica";
  const colour = STYLE_COLOURS[style];
  const order = design?.sectionOrder?.length ? design.sectionOrder : DEFAULT_ORDER;
  const lines = sectionLines(profile, evidence, design?.highlightSkills);

  pdf.setFont(font, "normal");
  pdf.setFontSize(11);
  const header = [
    contact?.name || "Professional Profile",
    capitaliseFirst(design?.tagline || profile.job_goal.data?.primary_goal || ""),
    contactLine(contact),
  ];
  const active = order.filter((id) => lines[id].length > 0);
  const content = [...header, ...active.flatMap((id) => ["", TITLES[id], ...lines[id]])];
  const wrapped: string[] = content.flatMap((text) => (text ? pdf.splitTextToSize(text, 174) : [""]));
  const lineHeight = Math.min(6, 250 / wrapped.length);
  if (lineHeight < 4) {
    return { ok: false, error: "This profile has too much content for a readable one-page PDF. Please shorten the content before exporting." };
  }

  pdf.setFillColor(colour);
  pdf.rect(18, 15, 174, 3, "F");
  const headings = active.map((id) => TITLES[id]);
  wrapped.forEach((line, index) => {
    const isName = index === 0;
    const isHeading = headings.includes(line);
    pdf.setFont(font, isName || isHeading ? "bold" : index === 1 && design ? "italic" : "normal");
    pdf.setFontSize(isName ? 18 : Math.min(11, lineHeight * 2));
    pdf.setTextColor(isName || isHeading ? colour : "#334155");
    pdf.text(line, 18, 28 + index * lineHeight);
  });
  const base = (contact?.name || "profile").replace(/[^a-z0-9]/gi, "_");
  return { ok: true, pdf, filename: `${base}_${style}_Profile.pdf` };
}
