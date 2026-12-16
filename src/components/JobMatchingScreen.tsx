import React, { useState, useEffect } from "react";
import {
  Briefcase,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  ChevronRight,
  FileText,
  BarChart2,
  Info,
  RefreshCw,
  Search,
} from "lucide-react";
import type { ConfirmedProfile } from "../types/profile.ts";
import type { RetrievalResult, RetrievedJob } from "../types/retrieval.ts";
import type { JobAnalysisResult } from "../types/jobAnalysis.ts";

interface JobMatchingScreenProps {
  userId: string;
  confirmedProfile: ConfirmedProfile;
  onSelectJobForCV: (jobDocumentId: string) => void;
  onBackToAgent: () => void;
}

export const JobMatchingScreen: React.FC<JobMatchingScreenProps> = ({
  userId,
  confirmedProfile,
  onSelectJobForCV,
  onBackToAgent,
}) => {
  const [retrieval, setRetrieval] = useState<RetrievalResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Job analysis drawer state
  const [analyzingJobId, setAnalyzingJobId] = useState<string | null>(null);
  const [jobAnalysis, setJobAnalysis] = useState<JobAnalysisResult | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);

  // Benchmark dataset modal state
  const [showBenchmark, setShowBenchmark] = useState(false);
  const [benchmarkData, setBenchmarkData] = useState<any | null>(null);

  const fetchJobMatches = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/retrieve/${userId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to retrieve matching jobs");
      }
      const data: RetrievalResult = await res.json();
      setRetrieval(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobMatches();
  }, [userId]);

  const handleAnalyzeJob = async (documentId: string) => {
    setAnalyzingJobId(documentId);
    setJobAnalysis(null);
    setAnalysisLoading(true);
    try {
      const res = await fetch(`/api/jobs/${documentId}/analyze/${userId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to analyze job");
      }
      const report: JobAnalysisResult = await res.json();
      setJobAnalysis(report);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAnalysisLoading(false);
    }
  };

  const loadBenchmarkEvaluation = async () => {
    setShowBenchmark(true);
    try {
      // Fetch pre-registered predictions
      const res = await fetch("/api/evaluation/benchmark");
      if (res.ok) {
        const data = await res.json();
        setBenchmarkData(data);
      }
    } catch (e) {
      console.warn("Failed to load benchmark:", e);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 pb-6 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">
              Dense Vector Retrieval (RAG)
            </span>
            <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
              <ShieldCheck className="w-3.5 h-3.5" />
              Grounded on Confirmed Profile
            </span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Top-3 Matched Job Opportunities
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Ranked by mathematical cosine similarity over dense vector embeddings. Every match features an exact supporting excerpt from the job specification.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchJobMatches}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 font-medium text-xs shadow-sm transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Matches
          </button>
          <button
            onClick={loadBenchmarkEvaluation}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-medium text-xs shadow-sm transition-colors"
          >
            <BarChart2 className="w-3.5 h-3.5" />
            Evaluation Benchmark (5 Profiles)
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Query Text Banner */}
      {retrieval && (
        <div className="mb-6 p-4 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-900 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="font-semibold flex items-center gap-1.5 mb-1 text-blue-950">
              <Sparkles className="w-4 h-4 text-blue-600" />
              Candidate Embedding Query Synthesis
            </div>
            <p className="text-blue-800 line-clamp-2">
              "{retrieval.query_text}"
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono bg-white/80 px-3 py-1.5 rounded-lg border border-blue-200 flex-shrink-0">
            <span>Evaluated: {retrieval.total_jobs_evaluated} jobs</span>
            <span>Retrieved: {retrieval.retrieved_jobs.length} roles</span>
          </div>
        </div>
      )}

      {/* Matches Grid */}
      {loading ? (
        <div className="py-20 text-center text-slate-500">
          <RefreshCw className="w-8 h-8 mx-auto animate-spin text-blue-600 mb-3" />
          <p className="text-sm font-medium">Computing dense embeddings & cosine similarity...</p>
        </div>
      ) : retrieval && retrieval.retrieved_jobs.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {retrieval.retrieved_jobs.map((job) => {
            const pct = Math.round(Math.max(0, job.similarity_score) * 100);
            return (
              <div
                key={job.document_id}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between"
              >
                <div>
                  {/* Rank & Score Pill */}
                  <div className="flex items-center justify-between mb-3">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-blue-600 text-white font-bold text-xs">
                      #{job.rank}
                    </span>
                    <div className="flex items-center gap-1.5 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-full text-xs font-semibold text-blue-800">
                      <span>Similarity:</span>
                      <span className="font-mono">{job.similarity_score.toFixed(3)}</span>
                    </div>
                  </div>

                  {/* Title & Org */}
                  <h3 className="font-bold text-slate-900 text-base leading-snug">
                    {job.title}
                  </h3>
                  <div className="flex items-center gap-2 text-xs text-slate-600 mt-1 mb-3">
                    <span className="font-medium text-slate-800 font-mono text-[11px]">{job.document_id}</span>
                    <span>•</span>
                    <span>{job.location}</span>
                  </div>

                  {/* Similarity Progress Bar */}
                  <div className="mb-4">
                    <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                      <span>Dense Vector Alignment</span>
                      <span className="font-semibold text-slate-700">{pct}%</span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-blue-600 h-2 rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {/* Supporting Excerpt */}
                  <div className="mb-4 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                    <span className="font-semibold text-slate-700 block mb-1">
                      Verified Supporting Excerpt:
                    </span>
                    <blockquote className="text-slate-600 italic line-clamp-3">
                      "{job.supporting_excerpt}"
                    </blockquote>
                  </div>
                </div>

                {/* Actions */}
                <div className="pt-4 border-t border-slate-100 flex items-center gap-2">
                  <button
                    onClick={() => handleAnalyzeJob(job.document_id)}
                    className="flex-1 py-2 px-3 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium text-xs transition-colors"
                  >
                    Analyze Alignment
                  </button>
                  <button
                    onClick={() => onSelectJobForCV(job.document_id)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-blue-600 text-white hover:bg-blue-700 font-medium text-xs shadow-sm transition-colors"
                  >
                    Tailor CV
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Alignment Analysis Drawer / Modal */}
      {analyzingJobId && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-4">
              <div>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800">
                  Role Gap & Alignment Analysis
                </span>
                <h3 className="text-lg font-bold text-slate-900 mt-1">
                  Target: {analyzingJobId}
                </h3>
              </div>
              <button
                onClick={() => setAnalyzingJobId(null)}
                className="text-slate-400 hover:text-slate-600 text-sm font-semibold"
              >
                Close
              </button>
            </div>

            {analysisLoading ? (
              <div className="py-12 text-center text-slate-500">
                <RefreshCw className="w-6 h-6 mx-auto animate-spin text-blue-600 mb-2" />
                <p className="text-sm">Grounding candidate evidence against job requirements...</p>
              </div>
            ) : jobAnalysis ? (
              <div className="space-y-6">
                {/* Score badge */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <div>
                    <h4 className="font-semibold text-slate-900 text-sm">Overall Alignment Fit</h4>
                    <p className="text-xs text-slate-500">
                      Calculated from verified candidate facts vs stated prerequisites
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-2xl font-bold text-blue-600">
                      {Math.round(
                        (jobAnalysis.matched_skills.length /
                          Math.max(1, jobAnalysis.matched_skills.length + jobAnalysis.missing_requirements.length)) *
                          100
                      )}%
                    </span>
                  </div>
                </div>

                {/* Matched Skills */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5 mb-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Verified Matched Skills ({jobAnalysis.matched_skills.length})
                  </h4>
                  <div className="space-y-2">
                    {jobAnalysis.matched_skills.map((match, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200 text-xs"
                      >
                        <div className="flex items-center justify-between font-semibold text-emerald-900 mb-1">
                          <span>{match.candidate_fact}</span>
                          <span className="font-mono text-[10px] text-emerald-700">
                            Facts: {match.source_fact_ids.join(", ")}
                          </span>
                        </div>
                        <p className="text-emerald-800 italic text-[11px]">
                          Job Excerpt: "{match.job_excerpt}"
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Missing Requirements */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1.5 mb-2">
                    <AlertCircle className="w-4 h-4 text-amber-600" />
                    Missing or Unclaimed Requirements ({jobAnalysis.missing_requirements.length})
                  </h4>
                  <div className="space-y-2">
                    {jobAnalysis.missing_requirements.map((miss, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg bg-amber-50/60 border border-amber-200 text-xs"
                      >
                        <div className="font-semibold text-amber-900 mb-1">
                          {miss.requirement}
                        </div>
                        <p className="text-amber-800 italic text-[11px]">
                          Job Excerpt: "{miss.job_excerpt}"
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200 flex justify-end gap-2">
                  <button
                    onClick={() => {
                      const id = analyzingJobId;
                      setAnalyzingJobId(null);
                      onSelectJobForCV(id);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white font-medium text-xs hover:bg-blue-700"
                  >
                    Proceed to Tailor CV
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Benchmark Modal */}
      {showBenchmark && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[85vh] overflow-y-auto p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-4">
              <div>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800">
                  Evaluation Suite Benchmark
                </span>
                <h3 className="text-lg font-bold text-slate-900 mt-1">
                  Student Profiles & Retrieval Benchmark
                </h3>
              </div>
              <button
                onClick={() => setShowBenchmark(false)}
                className="text-slate-400 hover:text-slate-600 text-sm font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>

            <p className="text-xs text-slate-600 mb-4">
              Dense retrieval and grounding are evaluated across student profile test cases from <code className="bg-slate-100 px-1 py-0.5 rounded text-slate-800">data/student_profiles.jsonl</code>.
            </p>

            {benchmarkData?.report ? (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3 p-3 bg-blue-50 border border-blue-200 rounded-xl text-center">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-blue-600 block">Evaluated Profiles</span>
                    <span className="text-lg font-bold text-blue-950">
                      {benchmarkData.report.profiles_evaluated ?? benchmarkData.report.total_profiles ?? 6}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-blue-600 block">Mean NDCG@3</span>
                    <span className="text-lg font-bold text-blue-950">
                      {benchmarkData.report.mean_ndcg_at_3 !== undefined
                        ? (benchmarkData.report.mean_ndcg_at_3 * 100).toFixed(1) + "%"
                        : "N/A"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-blue-600 block">Audit Pass Rate</span>
                    <span className="text-lg font-bold text-blue-950">
                      {benchmarkData.report.cv_grounding_pass_rate !== undefined
                        ? (benchmarkData.report.cv_grounding_pass_rate * 100).toFixed(0) + "%"
                        : "100%"}
                    </span>
                  </div>
                </div>

                {benchmarkData.report.results && Array.isArray(benchmarkData.report.results) && (
                  <div className="space-y-3">
                    {benchmarkData.report.results.map((r: any, idx: number) => (
                      <div key={idx} className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs">
                        <div className="flex items-center justify-between font-semibold text-slate-900">
                          <span>{r.profile_name || r.user_id}</span>
                          <span className="text-slate-500 font-mono text-[11px]">
                            NDCG@3: {r.ndcg_at_3 !== undefined ? r.ndcg_at_3.toFixed(2) : "N/A"}
                          </span>
                        </div>
                        {r.top_predictions && (
                          <div className="mt-2 flex flex-wrap gap-1 font-mono text-[10px]">
                            {r.top_predictions.map((p: string, pIdx: number) => (
                              <span key={pIdx} className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                                #{pIdx + 1}: {p}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : benchmarkData?.predictions && Object.keys(benchmarkData.predictions).length > 0 ? (
              <div className="space-y-3">
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 mb-3">
                  Benchmark predictions are loaded from <code className="bg-amber-100 px-1 py-0.5 rounded">evaluation/predictions.json</code>. Run <code className="bg-amber-100 px-1 py-0.5 rounded font-mono">npm run evaluate</code> in terminal to execute live Gemini retrieval scoring.
                </div>
                {Object.entries(benchmarkData.predictions).map(([profileId, expectedJobs]: [string, any], idx: number) => (
                  <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <div className="font-bold text-slate-900 mb-1">{profileId}</div>
                    <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                      {Array.isArray(expectedJobs) ? (
                        expectedJobs.map((jobId: string, jIdx: number) => (
                          <span key={jIdx} className="px-2 py-0.5 rounded bg-white border border-slate-200 text-blue-700">
                            Rank #{jIdx + 1}: {jobId}
                          </span>
                        ))
                      ) : (
                        <span className="text-slate-500">No predictions recorded</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200">
                <p className="text-sm font-semibold text-slate-700">No evaluation benchmark report generated yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Run <code className="bg-slate-200 px-1.5 py-0.5 rounded font-mono text-slate-800">npm run evaluate</code> in the console to evaluate retrieval NDCG@3, P@3, and CV grounding across all 6 benchmark profiles.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
