import { useState } from "react";
import type { ConfirmedProfile } from "../types/profile.ts";
import type { ProfileDesign, ProfileStyle, SectionId } from "../services/profileDesignService.ts";
import type { PdfEvidenceItem } from "../services/evidenceSummaryService.ts";
import { buildVisualProfilePdf, contactLine, dropDuplicateLines, DEFAULT_ORDER, STYLE_COLOURS, orderSkills } from "../services/visualProfilePdfService.ts";

type Props = {
  confirmedProfile: ConfirmedProfile;
  onBack: () => void;
};

export const VisualProfileScreen = ({ confirmedProfile, onBack }: Props) => {
  const [style, setStyle] = useState<ProfileStyle>("Modern");
  const [design, setDesign] = useState<ProfileDesign | null>(null);
  const [evidence, setEvidence] = useState<PdfEvidenceItem[]>([]);
  const [designing, setDesigning] = useState(false);
  const [error, setError] = useState("");

  const profile = confirmedProfile;
  const colour = STYLE_COLOURS[style];
  const order: SectionId[] = design?.sectionOrder?.length ? design.sectionOrder : DEFAULT_ORDER;
  const highlights = design?.highlightSkills ?? [];
  const skills = orderSkills(profile.skills.items.map((s) => s.name), highlights);

  // Same de-duplication as the PDF: hide a project line when a longer one already starts with it.
  const projectKeys = profile.projects.items.map((i) => [i.title, i.description].filter(Boolean).join(": "));
  const keptKeys = new Set(dropDuplicateLines(projectKeys));
  const seenKeys = new Set<string>();
  const projects = profile.projects.items.filter((_, i) => {
    const key = projectKeys[i];
    if (!keptKeys.has(key) || seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });

  const designWithAI = async () => {
    setDesigning(true);
    setError("");
    try {
      const res = await fetch(`/api/profile/design/${profile.user_id}`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Design request failed");
      setDesign(data.design);
      setEvidence(data.evidence || []);
      setStyle(data.design.style);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDesigning(false);
    }
  };

  const downloadPDF = () => {
    const result = buildVisualProfilePdf(profile, style, design, evidence);
    if (!result.ok || !result.pdf) {
      window.alert(result.error || "Could not create the PDF.");
      return;
    }
    result.pdf.save(result.filename);
  };

  const renderSection = (id: SectionId) => {
    switch (id) {
      case "skills":
        return skills.length > 0 && (
          <section key={id} className="mt-6">
            <h4 className="font-bold">Skills</h4>
            <div className="mt-2 flex flex-wrap gap-2">
              {skills.map((name) => (
                <span
                  key={name}
                  className="rounded-full px-3 py-1 text-sm"
                  style={highlights.includes(name) ? { background: colour, color: "white" } : { background: "#f1f5f9" }}
                >
                  {name}
                </span>
              ))}
            </div>
          </section>
        );
      case "experience":
        return profile.experience.items.length > 0 && (
          <section key={id} className="mt-6">
            <h4 className="font-bold">Experience</h4>
            {profile.experience.items.map((item) => (
              <div key={item.fact_id} className="mt-3">
                <p className="font-semibold">{[item.role, item.organisation].filter(Boolean).join(" — ")}</p>
                {item.dates && <p className="text-sm text-slate-500">{item.dates}</p>}
                {item.description && <p className="text-sm text-slate-600">{item.description}</p>}
              </div>
            ))}
          </section>
        );
      case "projects":
        return projects.length > 0 && (
          <section key={id} className="mt-6">
            <h4 className="font-bold">Projects</h4>
            {projects.map((item) => (
              <div key={item.fact_id} className="mt-3">
                <p className="font-semibold">{item.title}</p>
                {item.description && <p className="text-sm text-slate-600">{item.description}</p>}
              </div>
            ))}
          </section>
        );
      case "education":
        return profile.education.items.length > 0 && (
          <section key={id} className="mt-6">
            <h4 className="font-bold">Education</h4>
            {profile.education.items.map((item) => (
              <p key={item.fact_id} className="mt-2 text-sm">
                {item.qualification} · {item.institution}
                {item.dates ? ` · ${item.dates}` : ""}
              </p>
            ))}
          </section>
        );
      case "achievements":
        return profile.achievements.items.length > 0 && (
          <section key={id} className="mt-6">
            <h4 className="font-bold">Achievements</h4>
            {profile.achievements.items.map((item) => (
              <p key={item.fact_id} className="mt-2 text-sm">
                {item.title}
                {item.context ? ` · ${item.context}` : ""}
              </p>
            ))}
          </section>
        );
      case "evidence":
        return evidence.length > 0 && (
          <section key={id} className="mt-6">
            <h4 className="font-bold">Project Evidence</h4>
            {evidence.map((item) => (
              <p key={item.filename} className="mt-2 text-sm">
                <span className="font-semibold">{item.filename}</span>: {item.caption}
              </p>
            ))}
          </section>
        );
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-10">
      <button onClick={onBack} className="text-blue-600 mb-6">← Back</button>

      <h2 className="text-3xl font-bold">Professional Visual Profile</h2>
      <p className="text-slate-600 mt-2">
        Let AI design your one-page profile, or choose a style yourself. AI only arranges what you confirmed; it never adds new facts.
      </p>

      <div className="bg-white border rounded-xl p-6 mt-8">
        <div className="flex flex-wrap gap-3 mb-4">
          <button
            onClick={designWithAI}
            disabled={designing}
            className="rounded-lg bg-violet-600 px-5 py-3 font-semibold text-white disabled:opacity-60"
          >
            {designing ? "Designing…" : "✨ Design with AI"}
          </button>
          <button onClick={downloadPDF} className="rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white">
            Download Profile PDF
          </button>
        </div>

        {error && <p className="mb-4 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">{error}</p>}

        {design && (
          <div className="mb-4 rounded-lg border border-violet-200 bg-violet-50 p-4 text-sm text-slate-700">
            <p className="font-semibold text-violet-800">
              {design.source === "model" ? "AI design" : "Rule-based design (AI unavailable)"}: {design.style}
            </p>
            <p className="mt-1">{design.styleReason}</p>
            <p className="mt-1">Section order: {design.sectionOrder.join(" → ")}</p>
            {design.highlightSkills.length > 0 && <p className="mt-1">Highlighted skills: {design.highlightSkills.join(", ")}</p>}
            {design.notes.map((note) => (
              <p key={note} className="mt-1 text-amber-700">Safety check: {note}</p>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-4">
          {(["Modern", "Classic", "Creative"] as ProfileStyle[]).map((option) => (
            <button
              key={option}
              onClick={() => setStyle(option)}
              aria-pressed={style === option}
              className={`px-6 py-3 rounded-lg border ${
                style === option ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-700 border-slate-300"
              }`}
            >
              {option}
            </button>
          ))}
        </div>

        <div
          className="mt-8 rounded-xl border p-8"
          style={{ borderTop: `8px solid ${colour}`, fontFamily: style === "Classic" ? "Georgia, serif" : "inherit" }}
        >
          <p className="text-xs uppercase tracking-widest text-slate-500">Professional Profile · {style}</p>
          <h3 className="mt-3 text-3xl font-bold">{profile.contact_details.data?.name}</h3>
          <p className="mt-2 text-slate-600">{design?.tagline || profile.job_goal.data?.primary_goal}</p>
          <p className="mt-2 text-sm text-slate-500">
            {contactLine(profile.contact_details.data, " · ")}
          </p>
          {order.map((id) => renderSection(id))}
        </div>
      </div>
    </div>
  );
};
