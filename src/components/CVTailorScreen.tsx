import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Download,
  Edit3,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import type { ConfirmedProfile } from "../types/profile.ts";
import type { GeneratedCVDocument, CVSectionId, CVAuditFinding } from "../types/cv.ts";
import {
  applyAuditFindings,
  editKey,
  keepWording,
  pruneRemoved,
  recordEdit,
  summariseEdits,
  type EditMap,
  type EditRecord,
} from "../services/cvEditReview.ts";


async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds.`);
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

interface Props {
  userId: string;
  confirmedProfile: ConfirmedProfile;
  initialJobId: string;
  onBackToJobs: () => void;
  onOpenCVReview?: (cv: GeneratedCVDocument) => void;
}

export const CVTailorScreen: React.FC<Props> = ({
  userId,
  confirmedProfile,
  initialJobId,
  onBackToJobs,
  onOpenCVReview,
}) => {
  const [selectedJobId, setSelectedJobId] = useState(initialJobId);
  const [availableJobs, setAvailableJobs] = useState<Array<{ document_id: string; title: string }>>([]);
  const [cv, setCv] = useState<GeneratedCVDocument | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [highlightedFactId, setHighlightedFactId] = useState<string | null>(null);
  const [edits, setEdits] = useState<EditMap>({});
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [confirmingExport, setConfirmingExport] = useState(false);

  const fetchJobs = async () => {
    const res = await fetch(`/api/jobs/retrieve/${userId}`, { method: "POST" });
    if (!res.ok) return;
    const data = await res.json();
    setAvailableJobs((data.retrieved_jobs || []).map((j: any) => ({ document_id: j.document_id, title: j.title })));
  };

  const generate = async (jobId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithTimeout("/api/cv/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, documentId: jobId }),
      }, 18000);
      if (!res.ok) throw new Error((await res.json()).error || "CV generation failed");
      const doc: GeneratedCVDocument = await res.json();
      // Show the generated CV immediately. Evidence validation is not required for export.
      setCv(doc);
      setEdits({});
      setCheckError(null);
      setConfirmingExport(false);
      setLoading(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs().catch(() => undefined);
  }, [userId]);

  useEffect(() => {
    if (selectedJobId) generate(selectedJobId);
  }, [selectedJobId]);

  const mutate = (next: GeneratedCVDocument) => {
    setCv(next);
    setEdits((current) => pruneRemoved(current, next));
  };

  /** Runs the existing deterministic grounding audit (no AI call). It never blocks export. */
  const checkEdits = async (doc: GeneratedCVDocument) => {
    setChecking(true);
    setCheckError(null);
    try {
      const res = await fetchWithTimeout("/api/cv/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv: doc, userId, deterministicOnly: true }),
      }, 15000);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "The automatic check is unavailable.");
      const audit: { findings: CVAuditFinding[] } = await res.json();
      setEdits((current) => applyAuditFindings(current, audit.findings || []));
    } catch (e) {
      setCheckError(`Your edits were saved but could not be checked: ${(e as Error).message}`);
    } finally {
      setChecking(false);
    }
  };

  const saveTextEdit = () => {
    if (!cv || !editing) return;
    const next: GeneratedCVDocument = JSON.parse(JSON.stringify(cv));
    const text = draftText.trim();
    let key: string | null = null;
    let previous = "";
    if (editing === "summary") {
      key = editKey.summary();
      previous = cv.summary;
      next.summary = text;
    }
    if (editing.startsWith("exp:")) {
      const [, ei, bi] = editing.split(":").map(Number);
      key = editKey.bullet(cv.experience[ei].fact_id, bi);
      previous = cv.experience[ei].bullets[bi].text;
      next.experience[ei].bullets[bi].text = text;
    }
    if (editing.startsWith("proj:")) {
      const [, pi] = editing.split(":").map(Number);
      key = editKey.project(cv.projects[pi].fact_id);
      previous = cv.projects[pi].description || "";
      next.projects[pi].description = text;
      next.projects[pi].description_source_fact_ids ||= [next.projects[pi].fact_id];
    }
    if (editing.startsWith("heading:")) {
      const section = editing.split(":")[1] as CVSectionId;
      next.section_headings ||= {};
      next.section_headings[section] = text;
    }
    setEditing(null);
    setCv(next);
    setConfirmingExport(false);
    if (key) {
      const updated = recordEdit(edits, key, previous, text);
      setEdits(updated);
      if (updated[key]) checkEdits(next);
    }
  };

  const revertEdit = (record: EditRecord) => {
    if (!cv) return;
    const next: GeneratedCVDocument = JSON.parse(JSON.stringify(cv));
    const [kind, factId, index] = record.key.split(":");
    if (kind === "summary") next.summary = record.original;
    if (kind === "exp") {
      const item = next.experience.find((e) => e.fact_id === factId);
      if (item?.bullets[Number(index)]) item.bullets[Number(index)].text = record.original;
    }
    if (kind === "proj") {
      const item = next.projects.find((p) => p.fact_id === factId);
      if (item) item.description = record.original;
    }
    setCv(next);
    setEdits((current) => {
      const { [record.key]: _removed, ...rest } = current;
      return rest;
    });
  };

  const editSummary = summariseEdits(edits);

  const beginEdit = (key: string, text: string) => {
    setEditing(key);
    setDraftText(text);
  };

  const moveSection = (section: CVSectionId, direction: -1 | 1) => {
    if (!cv) return;
    const order = [...cv.section_order];
    const i = order.indexOf(section);
    const j = i + direction;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    mutate({ ...cv, section_order: order });
  };

  const removeSection = (section: CVSectionId) => {
    if (!cv || section === "summary") return;
    const next: GeneratedCVDocument = JSON.parse(JSON.stringify(cv));
    if (section === "skills") next.skills = [];
    if (section === "experience") next.experience = [];
    if (section === "projects") next.projects = [];
    if (section === "education") next.education = [];
    if (section === "achievements") next.achievements = [];
    next.section_order = next.section_order.filter((s) => s !== section);
    mutate(next);
  };

  const removeItem = (section: "experience" | "projects" | "education" | "achievements" | "skills", index: number) => {
    if (!cv) return;
    const next: any = JSON.parse(JSON.stringify(cv));
    next[section].splice(index, 1);
    if (next[section].length === 0) next.section_order = next.section_order.filter((s: string) => s !== section);
    mutate(next);
  };

  const downloadPdf = async (acknowledgement?: unknown) => {
    // Only an explicit `true` from the warning dialog counts; a click event from the Export button does not.
    const acknowledged = acknowledgement === true;
    if (!cv) {
      setError("Generate a CV before exporting it to PDF.");
      return;
    }
    if (editSummary.needsAcknowledgement && !acknowledged) {
      setConfirmingExport(true);
      return;
    }
    if (acknowledged) {
      // Exporting anyway is the candidate's explicit choice to keep their own wording.
      setEdits((current) => Object.keys(current).reduce((acc, key) => keepWording(acc, key), current));
    }
    setConfirmingExport(false);
    setDownloading(true);
    try {
      const res = await fetch("/api/cv/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv, userId, includeProvenanceAppendix: false }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "PDF export failed");
      const data = await res.json();
      const a = document.createElement("a");
      a.href = data.dataUri;
      a.download = `${cv.contact.name.replace(/\s+/g, "_")}_${cv.job_document_id}_CV.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  const factButton = (factId: string) => (
    <button
      onClick={() => setHighlightedFactId(factId)}
      className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${highlightedFactId === factId ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-500"}`}
    >
      {factId.slice(0, 12)}
    </button>
  );

  const visibleOrder = useMemo(() => cv?.section_order || [], [cv]);
  const sectionTitle = (id: CVSectionId) => cv?.section_headings?.[id] || ({
    summary: "Professional Summary",
    skills: "Skills",
    experience: "Experience",
    projects: "Projects",
    education: "Education",
    achievements: "Achievements",
  } as Record<CVSectionId, string>)[id];

  const sectionControls = (id: CVSectionId) => (
    <div className="flex items-center gap-1">
      <button onClick={() => beginEdit(`heading:${id}`, sectionTitle(id))} className="p-1 text-slate-400 hover:text-blue-600" title="Edit section heading"><Edit3 className="w-3 h-3" /></button>
      <button onClick={() => moveSection(id, -1)} className="p-1 text-slate-400 hover:text-blue-600" title="Move up"><ArrowUp className="w-3 h-3" /></button>
      <button onClick={() => moveSection(id, 1)} className="p-1 text-slate-400 hover:text-blue-600" title="Move down"><ArrowDown className="w-3 h-3" /></button>
      {id !== "summary" && <button onClick={() => removeSection(id)} className="p-1 text-slate-400 hover:text-rose-600" title="Remove section"><Trash2 className="w-3 h-3" /></button>}
    </div>
  );

  if (loading && !cv) {
    return <div className="max-w-5xl mx-auto py-24 text-center text-slate-500"><RefreshCw className="w-8 h-8 animate-spin mx-auto mb-3 text-blue-600" />Generating evidence-grounded CV…</div>;
  }

  if (!cv) {
    return (
      <div className="max-w-3xl mx-auto py-20 px-4">
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
          <div className="flex items-center gap-2 font-semibold"><AlertCircle className="w-5 h-5" />CV generation could not be completed.</div>
          <p className="mt-2 text-sm text-rose-700">{error || "No CV document was returned."}</p>
          <div className="mt-4 flex gap-3">
            <button onClick={() => generate(selectedJobId)} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Retry CV Generation</button>
            <button onClick={onBackToJobs} className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-semibold">Back to Job Matches</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-5 mb-6">
        <div>
          <button onClick={onBackToJobs} className="text-xs text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 mb-2"><ArrowLeft className="w-3 h-3" />Back to Job Matches</button>
          <div className="flex items-center gap-2 text-xs"><ShieldCheck className="w-4 h-4 text-emerald-600" />Confirmed profile hash: <code>{confirmedProfile.profile_hash.slice(0, 14)}…</code></div>
          <h1 className="text-2xl font-bold mt-1">Editable Evidence-Tailored CV</h1>
          <p className="text-sm text-slate-600">Edits apply only to this tailored CV and never change the confirmed profile.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={selectedJobId} onChange={(e) => setSelectedJobId(e.target.value)} className="border border-slate-300 rounded-lg px-3 py-2 text-xs min-w-0 max-w-full w-full sm:w-auto">
            {availableJobs.map((j) => <option key={j.document_id} value={j.document_id}>{j.title} ({j.document_id})</option>)}
          </select>
          {onOpenCVReview && <button onClick={() => { if (cv) onOpenCVReview(cv); }} className="rounded-lg border border-blue-300 bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-800">Review CV Layout</button>}
          <button onClick={downloadPdf} disabled={downloading || !cv} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 disabled:bg-slate-300 text-white text-xs font-semibold"><Download className="w-4 h-4" />{downloading ? "Exporting…" : "Export PDF"}</button>
        </div>
      </div>

      {error && <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-700 flex gap-2"><AlertCircle className="w-4 h-4" />{error}</div>}
      <EditStatusBanner summary={editSummary} checking={checking} checkError={checkError} onRetryCheck={() => cv && checkEdits(cv)} />
      {confirmingExport && (
        <div role="alertdialog" aria-labelledby="export-warning-title" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <div id="export-warning-title" className="font-semibold flex items-center gap-2"><AlertCircle className="w-4 h-4" />Some of your edits are not supported by your confirmed profile</div>
          <ul className="mt-2 list-disc pl-5 space-y-1">
            {(Object.values(edits) as EditRecord[]).filter((r) => r.status === "unsupported").map((r) => <li key={r.key}>&ldquo;{r.current}&rdquo; &mdash; {r.reason}</li>)}
          </ul>
          <p className="mt-2 text-xs">Only export wording you can stand behind. Keeping it does not add anything to your confirmed profile.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => setConfirmingExport(false)} className="px-3 py-1.5 rounded-lg border border-amber-400 bg-white text-xs font-semibold">Go back and fix</button>
            <button onClick={() => downloadPdf(true)} className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold">Keep my wording and export</button>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-sm p-8 space-y-6">
          <div className="border-b border-slate-200 pb-4">
            <h2 className="text-2xl font-bold">{cv.contact.name}</h2>
            <p className="text-sm text-slate-600">{cv.contact.email}{cv.contact.location ? ` • ${cv.contact.location}` : ""}</p>
            <p className="text-xs text-slate-500 mt-1">Tailored for {cv.job_title} • {cv.job_document_id}</p>
          </div>

          {visibleOrder.map((section) => (
            <section key={section} className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1">
                <div className="flex items-center gap-2"><h3 className="text-xs uppercase tracking-wider font-bold text-slate-600">{sectionTitle(section)}</h3>{sectionControls(section)}</div>
              </div>

              {editing === `heading:${section}` && <EditBox value={draftText} onChange={setDraftText} onSave={saveTextEdit} onCancel={() => setEditing(null)} />}

              {section === "summary" && (
                editing === "summary" ? <EditBox value={draftText} onChange={setDraftText} onSave={saveTextEdit} onCancel={() => setEditing(null)} multiline /> :
                <div><div className="group flex gap-2"><p className="flex-1 text-sm leading-relaxed">{cv.summary}</p><button onClick={() => beginEdit("summary", cv.summary)} aria-label="Edit summary" className="opacity-0 [@media(hover:none)]:opacity-100 group-hover:opacity-100 focus:opacity-100 text-slate-400"><Edit3 className="w-4 h-4" /></button></div>{edits["summary"] && <EditBadge record={edits["summary"]} onKeep={() => setEdits((c) => keepWording(c, "summary"))} onRevert={() => revertEdit(edits["summary"])} />}</div>
              )}

              {section === "skills" && <div className="flex flex-wrap gap-2">{cv.skills.map((s, i) => <span key={`${s.fact_id}-${i}`} className="group inline-flex items-center gap-1 px-2 py-1 bg-slate-50 border rounded text-xs">{s.name}{factButton(s.fact_id)}<button onClick={() => removeItem("skills", i)} className="text-slate-300 hover:text-rose-600"><Trash2 className="w-3 h-3" /></button></span>)}</div>}

              {section === "experience" && <div className="space-y-4">{cv.experience.map((e, ei) => <div key={e.fact_id} className="group border-l-2 border-slate-200 pl-3"><div className="flex items-center justify-between"><div><strong className="text-sm">{[e.role, e.organisation].filter(Boolean).join(" — ") || "Experience"}</strong>{(e.type || e.dates) && <div className="text-xs text-slate-500">{[e.type, e.dates].filter(Boolean).join(" | ")}</div>}</div><div className="flex gap-1">{factButton(e.fact_id)}<button onClick={() => removeItem("experience", ei)} className="text-slate-300 hover:text-rose-600"><Trash2 className="w-4 h-4" /></button></div></div><ul className="mt-2 space-y-2">{e.bullets.map((b, bi) => <li key={bi} className="flex gap-2 text-sm"><span>•</span>{editing === `exp:${ei}:${bi}` ? <div className="flex-1"><EditBox value={draftText} onChange={setDraftText} onSave={saveTextEdit} onCancel={() => setEditing(null)} /></div> : <div className="flex-1 group/b"><span>{b.text}</span><button onClick={() => beginEdit(`exp:${ei}:${bi}`, b.text)} aria-label="Edit bullet" className="ml-2 opacity-0 [@media(hover:none)]:opacity-100 group-hover/b:opacity-100 focus:opacity-100 text-slate-400"><Edit3 className="w-3 h-3 inline" /></button>{edits[editKey.bullet(e.fact_id, bi)] && <EditBadge record={edits[editKey.bullet(e.fact_id, bi)]} onKeep={() => setEdits((c) => keepWording(c, editKey.bullet(e.fact_id, bi)))} onRevert={() => revertEdit(edits[editKey.bullet(e.fact_id, bi)])} />}</div>}</li>)}</ul></div>)}</div>}

              {section === "projects" && <div className="space-y-4">{cv.projects.map((p, pi) => <div key={p.fact_id} className="border-l-2 border-slate-200 pl-3"><div className="flex justify-between gap-2"><div><strong className="text-sm">{p.title}</strong>{p.context && <div className="text-xs text-slate-500">{p.context}</div>}{p.technologies?.length ? <div className="text-xs text-slate-500">Technologies: {p.technologies.join(", ")}</div> : null}</div><div className="flex gap-1">{factButton(p.fact_id)}<button onClick={() => removeItem("projects", pi)} className="text-slate-300 hover:text-rose-600"><Trash2 className="w-4 h-4" /></button></div></div>{editing === `proj:${pi}` ? <EditBox value={draftText} onChange={setDraftText} onSave={saveTextEdit} onCancel={() => setEditing(null)} multiline /> : p.description && <div><p className="text-sm mt-2 group/p">{p.description}<button onClick={() => beginEdit(`proj:${pi}`, p.description || "")} aria-label="Edit project description" className="ml-2 opacity-0 [@media(hover:none)]:opacity-100 group-hover/p:opacity-100 focus:opacity-100 text-slate-400"><Edit3 className="w-3 h-3 inline" /></button></p>{edits[editKey.project(p.fact_id)] && <EditBadge record={edits[editKey.project(p.fact_id)]} onKeep={() => setEdits((c) => keepWording(c, editKey.project(p.fact_id)))} onRevert={() => revertEdit(edits[editKey.project(p.fact_id)])} />}</div>}</div>)}</div>}

              {section === "education" && <div className="space-y-3">{cv.education.map((e, i) => <div key={e.fact_id} className="flex justify-between"><div><strong className="text-sm">{e.qualification}</strong><div className="text-sm text-slate-600">{e.institution}</div>{e.dates && <div className="text-xs text-slate-500">{e.dates}</div>}{e.details && <div className="text-xs text-slate-500">{e.details}</div>}</div><div className="flex gap-1">{factButton(e.fact_id)}<button onClick={() => removeItem("education", i)} className="text-slate-300 hover:text-rose-600"><Trash2 className="w-4 h-4" /></button></div></div>)}</div>}

              {section === "achievements" && <div className="space-y-2">{cv.achievements.map((a, i) => <div key={a.fact_id} className="flex justify-between text-sm"><span>{a.title}{a.context ? ` — ${a.context}` : ""}</span><div className="flex gap-1">{factButton(a.fact_id)}<button onClick={() => removeItem("achievements", i)} className="text-slate-300 hover:text-rose-600"><Trash2 className="w-4 h-4" /></button></div></div>)}</div>}
            </section>
          ))}
        </div>

        <aside className="lg:col-span-4 space-y-4">
          <div className="bg-white border rounded-xl p-4">
            <h3 className="font-bold text-sm mb-2">Provenance Trace Inspector</h3>
            <p className="text-xs text-slate-500 mb-3">Internal assessment evidence. It is not included in the candidate-facing PDF.</p>
            <div className="space-y-2 max-h-[520px] overflow-y-auto">
              {(Object.entries(cv.provenance_index) as Array<[string, { category: string; summary: string }]>).map(([id, meta]) => <button key={id} onClick={() => setHighlightedFactId(id)} className={`w-full text-left p-2 rounded border text-xs ${highlightedFactId === id ? "border-blue-500 bg-blue-50" : "border-slate-200"}`}><div className="font-mono text-[10px] text-blue-700">{id}</div><div className="font-semibold text-slate-700">{meta.category}</div><div className="text-slate-500">{meta.summary}</div></button>)}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};

const EditBox: React.FC<{ value: string; onChange: (v: string) => void; onSave: () => void; onCancel: () => void; multiline?: boolean }> = ({ value, onChange, onSave, onCancel, multiline }) => (
  <div className="space-y-2">
    {multiline ? <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={3} className="w-full border border-blue-300 rounded-lg p-2 text-sm" /> : <input value={value} onChange={(e) => onChange(e.target.value)} className="w-full border border-blue-300 rounded-lg p-2 text-sm" />}
    <div className="flex gap-2"><button onClick={onSave} className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-600 text-white rounded text-xs"><Check className="w-3 h-3" />Save</button><button onClick={onCancel} className="inline-flex items-center gap-1 px-2 py-1 bg-slate-200 rounded text-xs"><X className="w-3 h-3" />Cancel</button></div>
  </div>
);

const EditStatusBanner: React.FC<{
  summary: ReturnType<typeof summariseEdits>;
  checking: boolean;
  checkError: string | null;
  onRetryCheck: () => void;
}> = ({ summary, checking, checkError, onRetryCheck }) => {
  if (summary.unedited && !checkError) {
    return (
      <div className="mb-4 p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex gap-2">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        <span>Every statement below was generated from your confirmed profile. If you edit the text, it is checked automatically for wording that is not in your profile.</span>
      </div>
    );
  }
  const tone = summary.unsupported ? "border-rose-200 bg-rose-50 text-rose-900" : "border-amber-200 bg-amber-50 text-amber-900";
  return (
    <div className={`mb-4 p-3 rounded-lg border text-xs ${tone}`} aria-live="polite">
      <div className="font-semibold">
        {summary.edited} edited {summary.edited === 1 ? "item" : "items"}
        {checking ? " · checking…" : ""}
        {summary.unchecked && !checking ? ` · ${summary.unchecked} not checked` : ""}
        {summary.unsupported ? ` · ${summary.unsupported} not supported by your profile` : ""}
        {summary.kept ? ` · ${summary.kept} kept in your own wording` : ""}
      </div>
      {checkError && <div className="mt-1">{checkError} <button onClick={onRetryCheck} className="underline font-semibold">Check again</button></div>}
      <p className="mt-1">The automatic check compares your wording with your confirmed profile. It can miss problems or flag acceptable wording, so it is not a verification. Edited CVs can always be exported.</p>
    </div>
  );
};

const EditBadge: React.FC<{ record: EditRecord; onKeep: () => void; onRevert: () => void }> = ({ record, onKeep, onRevert }) => {
  if (record.status === "unchecked") {
    return <div className="mt-1 text-[11px] text-amber-800"><span className="px-1.5 py-0.5 rounded bg-amber-100 font-semibold">Edited · not checked</span></div>;
  }
  if (record.status === "no_issues_found") {
    return <div className="mt-1 text-[11px] text-slate-600"><span className="px-1.5 py-0.5 rounded bg-slate-100 font-semibold">Edited · no unsupported wording found</span> <button onClick={onRevert} className="underline">Undo edit</button></div>;
  }
  if (record.status === "kept_by_candidate") {
    return <div className="mt-1 text-[11px] text-amber-900"><span className="px-1.5 py-0.5 rounded bg-amber-100 font-semibold">Your wording · not in confirmed profile</span> <button onClick={onRevert} className="underline">Restore original</button></div>;
  }
  return (
    <div role="alert" className="mt-1 rounded border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-900">
      <div className="font-semibold">Not supported by your confirmed profile</div>
      <div>{record.reason}</div>
      <div className="mt-1 flex flex-wrap gap-2">
        <button onClick={onRevert} className="underline font-semibold">Restore original</button>
        <button onClick={onKeep} className="underline">Keep my wording</button>
        <span className="text-rose-700">or click the pencil to correct it.</span>
      </div>
    </div>
  );
};
