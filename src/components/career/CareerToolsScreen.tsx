import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, FileImage, FileAudio, Eye, Mic, Square, AlertCircle, UploadCloud, RefreshCw, ShieldCheck } from "lucide-react";
import type { ConfirmedProfile } from "../../types/profile.ts";
import type { GeneratedCVDocument } from "../../types/cv.ts";

type Tab = "evidence" | "interview" | "review";
type FilePayload = { filename: string; mimeType: string; data: string };
type Evidence = {
  id: string; filename: string; observations: string[]; suggestedSkills: string[];
  followUpQuestions: string[]; cautions: string[]; approvedSkills: string[];
  approvedAchievement?: string; approvedAt?: string;
};
type Feedback = {
  transcript: string; relevance: number; clarity: number; strengths: string[];
  improvements: string[]; suggestedAnswerStructure: string; followUpQuestion: string;
};
type Review = {
  overview: string; readability: number; hierarchy: number; jobFocus: number;
  strengths: string[]; improvements: Array<{ area: string; issue: string; suggestion: string }>;
};
type JobOption = { document_id: string; title: string };

const panel = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";
const primary = "rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 px-4 py-2.5 text-sm font-semibold text-white transition-colors";
const secondary = "rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700";

async function post<T>(url: string, body: unknown): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 75000);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: controller.signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw new Error("The request took too long. Try a smaller file or retry.");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || `Request failed (${response.status}).`);
  return json as T;
}

async function filePayload(file: File): Promise<FilePayload> {
  if (file.size > 7 * 1024 * 1024) throw new Error("Select a file smaller than 7 MB.");
  if (file.size < 16) throw new Error("The selected file is empty or invalid.");
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsDataURL(file);
  });
  return { filename: file.name, mimeType: file.type || "application/octet-stream", data: dataUrl.split(",")[1] || "" };
}

function InfoList({ entries, empty }: { entries: string[]; empty?: string }) {
  return entries.length ? <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700">
    {entries.map((entry, i) => <li key={`${entry}-${i}`}>{entry}</li>)}
  </ul> : <p className="text-sm text-slate-500">{empty || "Nothing to display."}</p>;
}

function SectionTitle({ title, detail }: { title: string; detail: string }) {
  return <div className="mb-5"><h2 className="text-xl font-bold text-slate-900">{title}</h2><p className="mt-1 text-sm text-slate-600">{detail}</p></div>;
}

function EvidencePanel({ userId, locked, onUpdate }: { userId: string; locked: boolean; onUpdate: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [record, setRecord] = useState<Evidence | null>(null);
  const [records, setRecords] = useState<Evidence[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [achievement, setAchievement] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    setRecord(null); setRecords([]); setSelected([]); setAchievement(""); setFile(null);
    fetch(`/api/career/evidence/${encodeURIComponent(userId)}`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("Could not load evidence.")))
      .then((data) => setRecords(data.records || []))
      .catch(() => undefined);
  }, [userId]);

  const analyze = async () => {
    if (!file) return;
    setBusy(true); setError(""); setMessage(""); setRecord(null); setSelected([]); setAchievement("");
    try {
      const { record: result } = await post<{ record: Evidence }>("/api/career/evidence/analyze", { userId, file: await filePayload(file) });
      setRecord(result); setRecords((previous) => [...previous, result]);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const approve = async () => {
    if (!record) return;
    setBusy(true); setError("");
    try {
      const { record: result } = await post<{ record: Evidence }>("/api/career/evidence/approve", {
        userId, recordId: record.id, selectedSkills: selected, achievement: achievement.trim(),
      });
      setRecord(result);
      setRecords((previous) => previous.map((item) => item.id === result.id ? result : item));
      setMessage("Confirmed information was added to the draft profile. Return to profile review before confirming the profile.");
      onUpdate();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return <section className={panel}>
    <SectionTitle title="Project Evidence" detail="Upload an image or PDF of your work. Review the model's observations before confirming any personal claims." />
    <label className="block text-sm font-semibold text-slate-700 mb-2" htmlFor="evidence-file">Project image or document</label>
    <input id="evidence-file" type="file" accept=".pdf,image/png,image/jpeg,image/webp" className="block w-full text-sm border rounded-lg p-2" onChange={(event) => setFile(event.target.files?.[0] || null)} />
    <p className="mt-2 text-xs text-slate-500">PNG, JPEG, WebP or PDF, up to 7 MB. The file is sent to Google's Gemini API for analysis. This app does not store the file; the analysis text is kept in temporary memory with your session.</p>
    {file && file.type.startsWith("image/") && <SelectedImage file={file} />}
    <button className={`${primary} mt-4 flex items-center gap-2`} onClick={analyze} disabled={!file || busy}><UploadCloud size={17}/>{busy ? "Analysing file..." : "Analyse Evidence"}</button>
    {error && <ErrorMessage text={error}/>}
    {message && <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p>}
    {record && <div className="mt-6 space-y-4 border-t pt-5">
      <div><h3 className="font-bold text-sm mb-2">What is visible</h3><InfoList entries={record.observations}/></div>
      <div><h3 className="font-bold text-sm mb-2">Questions to confirm your contribution</h3><InfoList entries={record.followUpQuestions}/></div>
      <div className="rounded-lg bg-amber-50 p-3 border border-amber-200"><h3 className="text-sm font-bold text-amber-900 mb-2">Limitations</h3><InfoList entries={record.cautions} empty="An image alone does not establish who created the work."/></div>
      {locked ? <p className="rounded-lg bg-blue-50 text-blue-800 text-sm p-3">Your profile is locked. Evidence can be analysed, but new facts cannot be added to an already confirmed profile. Start a new candidate to build an updated profile.</p> : record.approvedAt ? <p className="text-sm text-emerald-700 flex items-center gap-2"><CheckCircle2 size={16}/> This evidence was approved.</p> : <div className="space-y-3 rounded-lg border p-4">
        <h3 className="font-bold text-sm">Confirm only what you personally know is true</h3>
        {record.suggestedSkills.map((skill) => <label key={skill} className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" className="mt-1" checked={selected.includes(skill)} onChange={(e) => setSelected((prev) => e.target.checked ? [...prev, skill] : prev.filter((entry) => entry !== skill))}/>{skill}</label>)}
        <label className="block text-sm font-semibold" htmlFor="achievement">Your own achievement statement (optional)</label>
        <textarea id="achievement" maxLength={320} rows={3} className="w-full rounded-lg border p-2 text-sm" placeholder="Describe what you personally did. Do not add unverified results." value={achievement} onChange={(e) => setAchievement(e.target.value)}/>
        <button className={primary} disabled={busy || (!selected.length && !achievement.trim())} onClick={approve}>Confirm and Add to Draft</button>
      </div>}
    </div>}
    {records.length > 0 && <div className="border-t mt-6 pt-4"><h3 className="font-bold text-sm mb-2">This session's evidence</h3><div className="space-y-2">{records.map((item) => <button key={item.id} className="flex w-full items-center justify-between rounded-lg border p-3 text-left text-sm hover:bg-slate-50" onClick={() => { setRecord(item); setSelected(item.approvedSkills); setAchievement(item.approvedAchievement || ""); }}><span className="truncate">{item.filename}</span><span className="shrink-0 text-xs text-slate-500">{item.approvedAt ? "Approved" : "Review"}</span></button>)}</div></div>}
  </section>;
}

function SelectedImage({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => { const objectUrl = URL.createObjectURL(file); setUrl(objectUrl); return () => URL.revokeObjectURL(objectUrl); }, [file]);
  return url ? <img src={url} alt="Selected project evidence" className="mt-3 max-w-full max-h-56 rounded-lg border object-contain"/> : null;
}

function ErrorMessage({ text }: { text: string }) {
  return <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="shrink-0 mt-0.5"/>{text}</p>;
}

function JobPicker({ jobs, value, setValue }: { jobs: JobOption[]; value: string; setValue: (value: string) => void }) {
  return <label className="block text-sm font-semibold mb-4">Target job
    <select className="mt-2 block w-full rounded-lg border border-slate-300 p-2.5 font-normal" value={value} onChange={(e) => setValue(e.target.value)}>
      <option value="">Select a job</option>
      {jobs.map((job) => <option key={job.document_id} value={job.document_id}>{job.title}</option>)}
    </select>
  </label>;
}

function Score({ label, value }: { label: string; value: number }) {
  return <div className="rounded-lg bg-slate-50 border p-3"><div className="text-xs text-slate-500">{label}</div><div className="font-bold text-xl text-blue-700">{value}<span className="text-sm font-normal text-slate-500"> / 5</span></div></div>;
}

function InterviewPanel({ userId, jobs, selectedJob }: { userId: string; jobs: JobOption[]; selectedJob: string }) {
  const [job, setJob] = useState(selectedJob);
  const [question, setQuestion] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => { setJob(selectedJob); setQuestion(""); setFeedback(null); setFile(null); }, [selectedJob]);
  useEffect(() => () => { if (recorder.current?.state === "recording") recorder.current.stop(); stream.current?.getTracks().forEach((track) => track.stop()); }, []);
  const stop = () => { if (recorder.current?.state === "recording") recorder.current.stop(); };
  const record = async () => {
    setError(""); setFile(null); setFeedback(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("This browser does not support microphone recording. Upload an audio file instead.");
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = input;
      const supported = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((type) => MediaRecorder.isTypeSupported(type));
      const rec = new MediaRecorder(input, supported ? { mimeType: supported } : undefined);
      recorder.current = rec;
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onerror = () => { setError("Recording failed. Try uploading an audio file."); setRecording(false); input.getTracks().forEach((track) => track.stop()); };
      rec.onstop = () => {
        const mime = rec.mimeType.split(";")[0] || "audio/webm";
        const ext = mime === "audio/mp4" ? "mp4" : mime === "audio/ogg" ? "ogg" : "webm";
        const blob = new Blob(chunks, { type: mime });
        setFile(new File([blob], `interview-answer.${ext}`, { type: mime }));
        setRecording(false);
        input.getTracks().forEach((track) => track.stop());
      };
      rec.start(1000); setRecording(true);
    } catch (e) { stream.current?.getTracks().forEach((track) => track.stop()); setError((e as Error).message); }
  };

  const nextQuestion = async () => {
    setError(""); setQuestion(""); setFeedback(null); setFile(null);
    if (!job) return;
    setBusy(true);
    try { const result = await post<{ question: string }>("/api/career/interview/question", { userId, documentId: job }); setQuestion(result.question); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const evaluate = async () => {
    if (!file || !question.trim() || !job) return;
    setBusy(true); setError(""); setFeedback(null);
    try {
      const result = await post<{ feedback: Feedback }>("/api/career/interview/evaluate", {
        userId, documentId: job, question, file: await filePayload(file),
      });
      setFeedback(result.feedback);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return <section className={panel}>
    <SectionTitle title="Interview Practice" detail="Answer a role-specific question by speaking, then receive feedback grounded in your confirmed profile." />
    <JobPicker jobs={jobs} value={job} setValue={(value) => { setJob(value); setQuestion(""); setFeedback(null); }}/>
    <button className={secondary} disabled={!job || busy || recording} onClick={nextQuestion}><RefreshCw className="inline w-4 h-4 mr-2"/>Get Interview Question</button>
    {question && <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mt-4"><h3 className="text-xs font-bold text-blue-900 uppercase">Interview question</h3><p className="mt-2 text-sm text-slate-800">{question}</p></div>}
    <div className="mt-5 space-y-3">
      <div className="flex items-center flex-wrap gap-2">
        <button className={recording ? `${secondary} flex items-center gap-2` : `${primary} flex items-center gap-2`} disabled={!question || busy} onClick={recording ? stop : record}>{recording ? <><Square size={16}/>Stop Recording</> : <><Mic size={16}/>Record Answer</>}</button>
        {recording && <span role="status" className="text-xs font-semibold text-rose-600">Recording from your microphone...</span>}
      </div>
      <div><label htmlFor="interview-audio" className="block text-xs font-semibold text-slate-600 mb-1">Or upload an audio recording</label><input id="interview-audio" type="file" accept="audio/*,.webm,.mp3,.m4a,.wav,.ogg" className="block w-full rounded-lg border p-2 text-sm" disabled={recording} onChange={(e) => setFile(e.target.files?.[0] || null)}/></div>
      {file && <div className="flex flex-col gap-2"><span className="text-xs text-slate-500">Selected: {file.name} ({(file.size / 1024).toFixed(0)} KB)</span><AudioPreview file={file}/></div>}
      <p className="text-xs text-slate-500">A short answer of 30 to 90 seconds is recommended. Maximum file size: 7 MB. The recording is sent to Google's Gemini API for transcription and feedback and is not stored by this app. Microphone access requires HTTPS.</p>
      <button className={primary} disabled={!job || !file || !question || busy || recording} onClick={evaluate}>{busy ? "Processing..." : "Get Answer Feedback"}</button>
    </div>
    {error && <ErrorMessage text={error}/>}
    {feedback && <div className="mt-6 border-t pt-5 space-y-4">
      <div className="grid grid-cols-2 gap-3"><Score label="Job relevance" value={feedback.relevance}/><Score label="Answer clarity" value={feedback.clarity}/></div>
      <div><h3 className="text-sm font-bold mb-2">What you said</h3><p className="rounded-lg bg-slate-50 border p-3 text-sm whitespace-pre-wrap">{feedback.transcript}</p></div>
      <div><h3 className="text-sm font-bold mb-2">What worked</h3><InfoList entries={feedback.strengths}/></div>
      <div><h3 className="text-sm font-bold mb-2">What to improve</h3><InfoList entries={feedback.improvements}/></div>
      <div className="rounded-lg bg-blue-50 border p-3"><h3 className="text-sm font-bold mb-2">Suggested answer structure</h3><p className="text-sm">{feedback.suggestedAnswerStructure}</p></div>
      <p className="text-sm"><strong>Follow-up question: </strong>{feedback.followUpQuestion}</p>
      <p className="text-xs text-slate-500">These scores are coaching feedback, not a hiring prediction. The model cannot verify personal achievements from a recording.</p>
    </div>}
  </section>;
}

function AudioPreview({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => { const objectUrl = URL.createObjectURL(file); setUrl(objectUrl); return () => URL.revokeObjectURL(objectUrl); }, [file]);
  return url ? <audio controls src={url} className="max-w-full"/> : null;
}

function ReviewPanel({ userId, jobs, selectedJob, cvForReview }: { userId: string; jobs: JobOption[]; selectedJob: string; cvForReview: GeneratedCVDocument | null }) {
  const [job, setJob] = useState(selectedJob);
  const [file, setFile] = useState<File | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setJob(selectedJob); setReview(null); }, [selectedJob]);
  const analyze = async () => {
    if (!file || !job) return;
    setBusy(true); setError(""); setReview(null);
    try {
      const result = await post<{ review: Review }>("/api/career/cv-review", {
        userId, documentId: job, file: await filePayload(file),
      });
      setReview(result.review);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const reviewCurrent = async () => {
    if (!cvForReview || !job) return;
    setBusy(true); setError(""); setReview(null);
    try {
      const result = await post<{ review: Review }>("/api/career/cv-review/current", {
        userId, documentId: job, cv: cvForReview,
      });
      setReview(result.review);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return <section className={panel}>
    <SectionTitle title="CV Review" detail="Assess a generated CV or upload a PDF or image. The vision model checks actual page appearance against your selected job." />
    <JobPicker jobs={jobs} value={job} setValue={setJob}/>
    {cvForReview && <div className="mb-5 rounded-lg border border-blue-200 bg-blue-50 p-4">
      <h3 className="font-bold text-sm text-blue-900 mb-1">Current edited CV is ready</h3>
      <p className="text-sm text-slate-600 mb-3">The app will render your current CV as a PDF and send it to Google's Gemini API for review.</p>
      <button className={primary} disabled={busy || job !== cvForReview.job_document_id} onClick={reviewCurrent}>{busy ? "Reviewing..." : "Review Current CV"}</button>
      {job !== cvForReview.job_document_id && <p className="mt-2 text-xs text-amber-700">Select the job this CV was generated for, or upload another document below.</p>}
    </div>}
    <label htmlFor="review-file" className="block text-sm font-semibold mb-2">Or upload a CV PDF or screenshot</label>
    <input id="review-file" type="file" accept=".pdf,image/png,image/jpeg,image/webp" className="block w-full rounded-lg border p-2 text-sm" onChange={(e) => setFile(e.target.files?.[0] || null)}/>
    <p className="text-xs text-slate-500 mt-2">Export your CV from the original CV screen, then upload that PDF here. Maximum file size: 7 MB. The file is sent to Google's Gemini API and is not stored by this app.</p>
    {file && file.type.startsWith("image/") && <SelectedImage file={file}/>}
    <button className={`${primary} mt-4 flex items-center gap-2`} disabled={!job || !file || busy} onClick={analyze}><Eye size={16}/>{busy ? "Reviewing CV..." : "Review CV Layout"}</button>
    {error && <ErrorMessage text={error}/>}
    {review && <div className="mt-6 pt-5 border-t space-y-4">
      <p className="text-sm text-slate-700">{review.overview}</p>
      <div className="grid grid-cols-3 gap-2"><Score label="Readability" value={review.readability}/><Score label="Layout" value={review.hierarchy}/><Score label="Job focus" value={review.jobFocus}/></div>
      <div><h3 className="text-sm font-bold mb-2">What works</h3><InfoList entries={review.strengths}/></div>
      <div><h3 className="text-sm font-bold mb-2">Suggested changes</h3><div className="space-y-3">{review.improvements.map((issue, i) => <div key={i} className="border rounded-lg p-3 text-sm"><div className="font-semibold">{issue.area}</div><p className="text-slate-600 mt-1">{issue.issue}</p><p className="text-blue-800 mt-1">Suggestion: {issue.suggestion}</p></div>)}</div></div>
      <p className="text-xs text-slate-500">Visual feedback is advisory. It cannot predict recruitment outcomes or guarantee ATS compatibility.</p>
    </div>}
  </section>;
}

export function CareerToolsScreen({ userId, confirmedProfile, selectedJobId, initialTab, cvForReview, onBack, onDraftUpdated }: {
  userId: string; confirmedProfile: ConfirmedProfile | null; selectedJobId: string | null;
  initialTab: Tab; cvForReview: GeneratedCVDocument | null; onBack: () => void; onDraftUpdated: () => void;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [jobs, setJobs] = useState<JobOption[]>([]);
  useEffect(() => { setTab(initialTab); }, [initialTab]);
  useEffect(() => {
    fetch("/api/jobs").then((res) => res.json()).then((data) => setJobs(data.jobs || [])).catch(() => undefined);
  }, []);
  const tabs: Array<{ id: Tab; name: string; icon: React.ReactNode }> = [
    { id: "evidence", name: "Project Evidence", icon: <FileImage size={17}/> },
    { id: "interview", name: "Interview Practice", icon: <FileAudio size={17}/> },
    { id: "review", name: "CV Review", icon: <Eye size={17}/> },
  ];
  return <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
    <button className="text-sm text-slate-600 hover:text-blue-700 flex items-center gap-2 mb-4" onClick={onBack}><ArrowLeft size={16}/>Back to CV Builder</button>
    <div className="mb-6"><h1 className="text-3xl font-bold tracking-tight">Career Tools</h1><p className="text-slate-600 text-sm mt-2">Show evidence of your work, practise interviews, and improve your CV layout.</p></div>
    <div className="flex flex-wrap gap-2 mb-5" role="tablist" aria-label="Career tools">
      {tabs.map((item) => <button key={item.id} role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold border ${tab === item.id ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>{item.icon}{item.name}</button>)}
    </div>
    {tab === "evidence" && <EvidencePanel userId={userId} locked={Boolean(confirmedProfile)} onUpdate={onDraftUpdated}/>}
    {tab !== "evidence" && !confirmedProfile && <div className={`${panel} text-sm text-amber-800 flex gap-3`}><ShieldCheck size={20}/>Confirm your candidate profile first. Interview Practice and CV Review require a confirmed profile and a target job.</div>}
    {tab === "interview" && confirmedProfile && <InterviewPanel userId={userId} jobs={jobs} selectedJob={selectedJobId || ""}/>}
    {tab === "review" && confirmedProfile && <ReviewPanel userId={userId} jobs={jobs} selectedJob={selectedJobId || ""} cvForReview={cvForReview}/>}
  </div>;
}
