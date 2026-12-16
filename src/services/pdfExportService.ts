import { jsPDF } from "jspdf";
import { GeneratedCVDocument, CVSectionId } from "../types/cv.ts";
import type { PdfEvidenceItem } from "./evidenceSummaryService.ts";

export interface CVPdfExportOptions {
  includeProvenanceAppendix?: boolean;
  /** Candidate-approved project evidence, rendered as a "Project Evidence" section (approved, not independently verified). */
  evidence?: PdfEvidenceItem[];
}

/** Display-only: capitalises the first letter (e.g. a role typed in lower case). Never changes words. */
export function capitaliseFirst(value: string | undefined): string {
  const text = String(value || "");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function cleanOptionalContactValue(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const normalized = trimmed.toLowerCase();
  if (["null", "unknown", "undefined", "n/a", "na", "none", "not provided"].includes(normalized)) {
    return undefined;
  }
  // Internal placeholders such as "absent/unknown" or "absent" must never appear on a CV
  if (/^(absent|unknown|none|not provided|n\/a)(\s*[\/,]\s*(absent|unknown|none|not provided|n\/a))*$/.test(normalized)) {
    return undefined;
  }
  return trimmed;
}

export function buildCVPdfDocument(
  cv: GeneratedCVDocument,
  options: CVPdfExportOptions = {}
): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;
  const bottom = 54;
  let y = 44;

  const ensure = (height: number) => {
    if (y + height > pageHeight - bottom) {
      doc.addPage();
      y = 44;
    }
  };
  const lines = (text: string, width = contentWidth) => doc.splitTextToSize(text, width) as string[];
  const writeWrapped = (text: string, x: number, width: number, lineHeight = 11) => {
    const wrapped = lines(text, width);
    ensure(wrapped.length * lineHeight + 2);
    doc.text(wrapped, x, y);
    y += wrapped.length * lineHeight;
  };
  const heading = (title: string) => {
    ensure(26);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    doc.text(title.toUpperCase(), margin, y);
    y += 4;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.7);
    doc.line(margin, y, pageWidth - margin, y);
    y += 12;
  };

  doc.setProperties({
    title: `${cv.contact.name} - CV - ${cv.job_title}`,
    author: cv.contact.name,
    subject: `Tailored CV for ${cv.target_role}`,
    keywords: cv.skills.slice(0, 10).map((s) => s.name).join(", "),
    creator: "CareerOS CV Builder",
  });

  // Accent bar at the top of the first page
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 0, pageWidth, 8, "F");
  y = 52;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42);
  writeWrapped(cv.contact.name, margin, contentWidth, 21);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(37, 99, 235);
  writeWrapped(capitaliseFirst(cv.target_role || cv.job_title), margin, contentWidth, 12);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  if (cv.job_title && cv.job_title !== cv.target_role) {
    writeWrapped(`Tailored for: ${cv.job_title}`, margin, contentWidth, 10);
  }

  const contactParts = [
    cleanOptionalContactValue(cv.contact.email),
    cleanOptionalContactValue(cv.contact.phone),
    cleanOptionalContactValue(cv.contact.location),
    ...(cv.contact.links || []).map(cleanOptionalContactValue),
  ].filter((value): value is string => Boolean(value))
    // do not repeat the candidate's name or the same value twice in the contact line
    .filter((value, index, all) => value.toLowerCase() !== cv.contact.name.trim().toLowerCase() && all.indexOf(value) === index);
  doc.setFontSize(8.5);
  writeWrapped(contactParts.join("  •  "), margin, contentWidth, 10);
  y += 8;

  const renderSummary = () => {
    if (!cv.summary?.trim()) return;
    heading(cv.section_headings?.summary || "Professional Summary");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.2);
    doc.setTextColor(51, 65, 85);
    writeWrapped(cv.summary.trim(), margin, contentWidth, 11.5);
    y += 6;
  };

  const renderSkills = () => {
    if (!cv.skills.length) return;
    heading(cv.section_headings?.skills || "Skills");
    const matched = cv.skills.filter((s) => s.is_matched);
    const other = cv.skills.filter((s) => !s.is_matched);
    const skillRow = (label: string, items: typeof cv.skills) => {
      if (!items.length) return;
      const text = `${label}: ${items.map((s) => s.name).join("  •  ")}`;
      const wrapped = lines(text, contentWidth);
      ensure(wrapped.length * 11 + 2);
      // bold label, normal list
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.2);
      doc.setTextColor(15, 23, 42);
      const labelWidth = doc.getTextWidth(`${label}: `);
      doc.text(`${label}:`, margin, y);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(51, 65, 85);
      const rest = lines(items.map((s) => s.name).join("  •  "), contentWidth - labelWidth);
      doc.text(rest, margin + labelWidth, y);
      y += rest.length * 11;
    };
    if (matched.length) {
      skillRow("Relevant to this role", matched);
      skillRow("Additional skills", other);
    } else {
      skillRow("Skills", other);
    }
    y += 5;
  };

  const renderExperience = () => {
    if (!cv.experience.length) return;
    heading(cv.section_headings?.experience || "Experience");
    for (const exp of cv.experience) {
      ensure(26);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      const title = [capitaliseFirst(exp.role), exp.organisation].filter(Boolean).join(" — ") || "Experience";
      if (exp.dates) {
        doc.setFontSize(8.2);
        const dateWidth = doc.getTextWidth(exp.dates);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(100, 116, 139);
        doc.text(exp.dates, pageWidth - margin - dateWidth, y);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(15, 23, 42);
        writeWrapped(title, margin, contentWidth - dateWidth - 8, 11.5);
      } else {
        writeWrapped(title, margin, contentWidth, 11.5);
      }
      if (exp.type) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8.2);
        doc.setTextColor(100, 116, 139);
        writeWrapped(exp.type, margin, contentWidth, 10);
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.7);
      doc.setTextColor(51, 65, 85);
      for (const bullet of exp.bullets) {
        const wrapped = lines(capitaliseFirst(bullet.text), contentWidth - 16);
        ensure(wrapped.length * 10.5 + 3);
        doc.text("•", margin + 2, y);
        doc.text(wrapped, margin + 14, y);
        y += wrapped.length * 10.5 + 2;
      }
      y += 5;
    }
  };

  const renderProjects = () => {
    if (!cv.projects.length) return;
    heading(cv.section_headings?.projects || "Projects");
    for (const proj of cv.projects) {
      ensure(24);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      writeWrapped(proj.title, margin, contentWidth, 11.5);
      if (proj.context) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8.2);
        doc.setTextColor(100, 116, 139);
        writeWrapped(proj.context, margin, contentWidth, 10);
      }
      if (proj.technologies?.length) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.2);
        doc.setTextColor(71, 85, 105);
        writeWrapped(`Technologies: ${proj.technologies.join(", ")}`, margin, contentWidth, 10);
      }
      if (proj.description) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.7);
        doc.setTextColor(51, 65, 85);
        const wrapped = lines(proj.description, contentWidth - 16);
        ensure(wrapped.length * 10.5 + 3);
        doc.text("•", margin + 2, y);
        doc.text(wrapped, margin + 14, y);
        y += wrapped.length * 10.5 + 2;
      }
      y += 5;
    }
  };

  const renderEducation = () => {
    if (!cv.education.length) return;
    heading(cv.section_headings?.education || "Education");
    for (const edu of cv.education) {
      ensure(24);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      writeWrapped(edu.qualification, margin, contentWidth, 11.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.8);
      doc.setTextColor(71, 85, 105);
      writeWrapped(edu.institution, margin, contentWidth, 10.5);
      if (edu.dates) writeWrapped(edu.dates, margin, contentWidth, 10);
      if (edu.details) {
        doc.setTextColor(100, 116, 139);
        writeWrapped(edu.details, margin, contentWidth, 10);
      }
      y += 4;
    }
  };

  const renderAchievements = () => {
    if (!cv.achievements.length) return;
    heading(cv.section_headings?.achievements || "Achievements");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    doc.setTextColor(51, 65, 85);
    for (const ach of cv.achievements) {
      const text = ach.context ? `${ach.title} — ${ach.context}` : ach.title;
      const wrapped = lines(text, contentWidth - 16);
      ensure(wrapped.length * 10.5 + 3);
      doc.text("•", margin + 2, y);
      doc.text(wrapped, margin + 14, y);
      y += wrapped.length * 10.5 + 2;
    }
    y += 4;
  };

  const renderers: Record<CVSectionId, () => void> = {
    summary: renderSummary,
    skills: renderSkills,
    experience: renderExperience,
    projects: renderProjects,
    education: renderEducation,
    achievements: renderAchievements,
  };
  const order = cv.section_order?.length
    ? cv.section_order
    : (["summary", "skills", "experience", "projects", "education", "achievements"] as CVSectionId[]);
  for (const section of order) renderers[section]?.();

  // Project Evidence: only evidence the candidate approved (multimodal feature). It is not
  // independently verified, so the heading must not say "Verified".
  if (options.evidence?.length) {
    heading("Project Evidence");
    for (const item of options.evidence) {
      ensure(40);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      writeWrapped(`Evidence file: ${item.filename}`, margin, contentWidth, 11.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.2);
      doc.setTextColor(51, 65, 85);
      writeWrapped(item.caption, margin + 10, contentWidth - 10, 11);
      if (item.skills.length) {
        doc.setFontSize(8.5);
        doc.setTextColor(71, 85, 105);
        writeWrapped(`Skills confirmed by the candidate: ${item.skills.join(", ")}`, margin + 10, contentWidth - 10, 10.5);
      }
      y += 4;
    }
  }

  if (options.includeProvenanceAppendix) {
    doc.addPage();
    y = 44;
    heading("Internal Provenance Appendix");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    writeWrapped("Internal assessment evidence only. This appendix is not part of the candidate-facing CV.", margin, contentWidth, 10);
    y += 5;
    for (const [id, meta] of Object.entries(cv.provenance_index) as Array<[string, { category: string; summary: string }]>) {
      ensure(20);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(51, 65, 85);
      writeWrapped(id, margin, contentWidth, 10);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(100, 116, 139);
      writeWrapped(`${meta.category}: ${meta.summary}`, margin + 10, contentWidth - 10, 10);
      y += 3;
    }
  }

  // Footer on every page: name, generation date and page number
  const total = doc.getNumberOfPages();
  const generated = cv.generated_at ? cv.generated_at.slice(0, 10) : "";
  for (let page = 1; page <= total; page++) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`${cv.contact.name}${generated ? `  •  Generated ${generated}` : ""}`, margin, pageHeight - 22);
    const label = `Page ${page} of ${total}`;
    doc.text(label, pageWidth - margin - doc.getTextWidth(label), pageHeight - 22);
  }

  return doc;
}

export function downloadCVPdf(
  cv: GeneratedCVDocument,
  options: CVPdfExportOptions = {},
  filename?: string
): void {
  const doc = buildCVPdfDocument(cv, options);
  const safeName = cv.contact.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  doc.save(filename || `CV_${safeName}_${cv.job_document_id}.pdf`);
}

export function getCVPdfDataUri(
  cv: GeneratedCVDocument,
  options: CVPdfExportOptions = {}
): string {
  return buildCVPdfDocument(cv, options).output("datauristring");
}
