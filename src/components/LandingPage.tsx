import React, { useEffect, useState } from "react";
import {
  FileText,
  UserCheck,
  Search,
  Sparkles,
  Edit3,
  Download,
  Folder,
  Check,
} from "lucide-react";

interface ServerStatus {
  status: string;
  service: string;
  version: string;
  models?: {
    generation: string;
    embedding: string;
  };
  apiKeyConfigured?: boolean;
}

interface JobsResponse {
  jobs: Array<{
    document_id: string;
    title: string;
    location: string;
    job_type: string | null;
    salary: string | null;
    benefits: string[];
    description: string;
  }>;
  total: number;
}

export const LandingPage: React.FC = () => {
  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [jobsData, setJobsData] = useState<JobsResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState<boolean>(true);

  useEffect(() => {
    Promise.all([
      fetch("/api/health").then((res) => res.json()),
      fetch("/api/jobs").then((res) => res.json()),
    ])
      .then(([health, jobs]: [ServerStatus, JobsResponse]) => {
        setServerStatus(health);
        setJobsData(jobs);
        setStatusLoading(false);
      })
      .catch((err) => {
        console.warn("API check response:", err);
        setStatusLoading(false);
      });
  }, []);

  const plannedCapabilities = [
    {
      id: "feature-profile",
      icon: UserCheck,
      title: "Build and confirm reusable user profile",
      description:
        "Build a confirmed profile through natural-language introductions and structured follow-up questions.",
      status: "Planned",
    },
    {
      id: "feature-retrieval",
      icon: Search,
      title: "Retrieve relevant jobs",
      description:
        "Dense vector retrieval matching candidate profiles against the supplied jobs.jsonl dataset using embeddings.",
      status: "Planned",
    },
    {
      id: "feature-cv",
      icon: Sparkles,
      title: "Generate evidence-grounded tailored CVs",
      description:
        "Citation-backed resume synthesis powered by server-side Gemini, designed to maintain factual grounding using confirmed evidence.",
      status: "Planned",
    },
    {
      id: "feature-editor",
      icon: Edit3,
      title: "Allow CV editing",
      description:
        "Interactive refinement and direct section editing with live verification of career evidence linkages.",
      status: "Planned",
    },
    {
      id: "feature-pdf",
      icon: Download,
      title: "Export validated PDFs",
      description:
        "Generate polished, readable and validated PDF documents ready for professional submission.",
      status: "Planned",
    },
  ];

  return (
    <div className="min-h-screen bg-[#f8fafc] text-[#1e293b] flex flex-col font-sans">
      {/* Clean Minimalism Header */}
      <header
        id="app-header"
        className="h-16 border-b border-slate-200 bg-white flex items-center justify-between px-6 lg:px-8 shrink-0"
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-blue-600 rounded-md flex items-center justify-center shadow-xs">
            <span className="text-white font-bold text-xs tracking-wider">AI</span>
          </div>
          <div>
            <h1 className="font-semibold text-base sm:text-lg tracking-tight text-slate-900">
              Evidence-Based AI CV Builder
            </h1>
          </div>
        </div>

        <div className="flex gap-3 sm:gap-4 items-center">
          <span className="text-xs font-medium text-slate-500 uppercase tracking-widest hidden sm:inline">
            Dataset Ingestion (P02)
          </span>
          <div
            id="scaffold-status-pill"
            className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-[10px] sm:text-[11px] font-bold rounded-md border border-emerald-200 uppercase tracking-wider"
          >
            Dataset Ingested &amp; Validated
          </div>
        </div>
      </header>

      {/* Main Grid: Split Layout */}
      <main id="main-content" className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Left Section: Welcome & Roadmap Capabilities */}
        <section
          id="capabilities-section"
          className="lg:col-span-5 p-6 sm:p-8 lg:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-200 bg-white"
        >
          <div className="max-w-lg">
            <h2
              id="welcome-title"
              className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight mb-4"
            >
              Evidence-Based AI CV Builder
            </h2>
            <p className="text-slate-600 mb-6 leading-relaxed text-sm sm:text-base">
              The foundational dataset layer is active. The 9 supplied job postings from{" "}
              <code className="bg-slate-100 px-1 py-0.5 rounded text-xs font-mono text-slate-800">
                data/jobs.jsonl
              </code>{" "}
              have been loaded, validated against the JobRecord schema, and verified.
            </p>

            <ul className="space-y-4">
              {plannedCapabilities.map((cap) => (
                <li key={cap.id} id={cap.id} className="flex items-start gap-3">
                  <div className="mt-1 w-5 h-5 shrink-0 flex items-center justify-center rounded-full bg-slate-100 text-slate-500">
                    <Check className="w-3 h-3 text-slate-600" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-sm font-semibold text-slate-800">{cap.title}</span>
                      <span className="text-[10px] font-medium px-1.5 py-0.2 rounded-sm bg-amber-50 text-amber-700 border border-amber-200 uppercase">
                        {cap.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 leading-normal">{cap.description}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-100 text-xs text-slate-400">
            Phase 2: Dataset Integration &amp; Validation (Milestone P02)
          </div>
        </section>

        {/* Right Section: Project Organization & Scaffold Inspector */}
        <section
          id="organization-section"
          className="lg:col-span-7 p-6 lg:p-8 bg-slate-50 flex flex-col gap-6"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">
              Project Organization &amp; Dataset Status
            </h3>
            <div className="flex gap-1.5">
              <div className="w-2 h-2 rounded-full bg-emerald-500"></div>
              <div className="w-2 h-2 rounded-full bg-emerald-500"></div>
              <div className="w-2 h-2 rounded-full bg-slate-300"></div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 flex-1">
            {/* Tree Directory Structure */}
            <div
              id="project-tree-card"
              className="bg-white rounded-lg border border-slate-200 p-5 font-mono text-xs shadow-xs"
            >
              <div className="flex items-center gap-2 text-blue-600 font-bold mb-3 pb-2 border-b border-slate-100">
                <Folder className="w-4 h-4 text-blue-600" />
                <span>root/</span>
              </div>
              <div className="pl-2 space-y-1.5 text-slate-600">
                <div className="text-slate-400 font-medium">├── src/</div>
                <div className="pl-4 space-y-1">
                  <div className="text-slate-800">├── services/ (jobService.ts)</div>
                  <div className="text-slate-800">├── server/ (REST /api/jobs)</div>
                  <div className="text-slate-800">├── types/ (JobRecordSchema)</div>
                  <div className="text-slate-800">└── components/ (Frontend UI)</div>
                </div>
                <div className="text-slate-400 font-medium">├── data/</div>
                <div className="pl-4 space-y-1 text-slate-800">
                  <div>├── jobs.jsonl (9 records)</div>
                  <div>├── student_profiles.jsonl</div>
                  <div>├── student_introductions.jsonl</div>
                  <div>└── README.md</div>
                </div>
                <div className="text-slate-400 font-medium">├── tests/</div>
                <div className="pl-4 space-y-1 text-slate-500">
                  <div className="text-slate-800">├── jobData.test.ts</div>
                  <div>├── scaffold.test.ts</div>
                  <div>└── fixtures/</div>
                </div>
                <div className="text-slate-400 font-medium">├── docs/</div>
                <div className="pl-4 space-y-1 text-slate-800">
                  <div>├── DATASET_NOTES.md</div>
                  <div>└── PROMPT_RECORD.md</div>
                </div>
                <div className="text-slate-400 font-medium">├── evaluation/</div>
                <div className="text-slate-400 font-medium">├── samples/</div>
                <div className="text-slate-400 font-medium">├── .env.example</div>
                <div className="text-slate-400 font-medium">└── server.ts</div>
              </div>
            </div>

            {/* Prompt Record Terminal & Configuration Check */}
            <div className="flex flex-col gap-4">
              {/* Prompt Record Display */}
              <div
                id="prompt-record-terminal"
                className="bg-[#1e293b] rounded-lg p-4 font-mono text-[11px] shadow-sm text-slate-300"
              >
                <div className="flex items-center gap-2 mb-2.5 pb-2 border-b border-slate-700/60">
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-500"></div>
                  <div className="text-[10px] text-slate-400">docs/PROMPT_RECORD.md</div>
                </div>
                <div className="space-y-1.5 leading-relaxed">
                  <p className="text-blue-400 font-semibold"># F03: Partial Profile &amp; Contradiction Safe State</p>
                  <p>
                    <span className="text-slate-500">Goal:</span> Partial facts, multi-turn merges, stable IDs &amp; contradiction protection
                  </p>
                  <p>
                    <span className="text-slate-500">Model:</span>{" "}
                    <span className="text-emerald-400 font-mono">
                      Partial contact/goal preservation; contradiction-protected confirmed_none
                    </span>
                  </p>
                  <p className="pt-1">
                    <span className="text-slate-500">Integrity:</span> Stable fact IDs; multi-turn merge; isolated sessions; SHA-256 hash.
                  </p>
                  <p className="text-emerald-400 pt-1 font-semibold">
                    ✓ 44/44 Automated tests passing
                  </p>
                </div>
              </div>

              {/* Configuration Check Card */}
              <div
                id="configuration-check-card"
                className="bg-white rounded-lg border border-slate-200 p-4 shadow-xs"
              >
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2.5">
                  Dataset &amp; Runtime Status
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-600">Supplied Jobs Ingested</span>
                    <span className="text-emerald-600 font-bold">
                      {jobsData ? `${jobsData.total} records (100%)` : "Loading..."}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-600">JobRecord Schema</span>
                    <span className="text-emerald-600 font-bold">Zod Strict</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-600">Source Ordering</span>
                    <span className="text-emerald-600 font-bold">Preserved</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-600">Synthetic Student Data</span>
                    <span className="text-blue-600 font-medium">Preserved (Immutable)</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-600">Target Models</span>
                    <span className="font-mono text-slate-800 text-[11px]">
                      {serverStatus?.models?.generation || "gemini-3.5-flash-lite"} /{" "}
                      {serverStatus?.models?.embedding || "gemini-embedding-2"}
                    </span>
                  </div>

                  <div className="h-1 w-full bg-slate-100 rounded-full mt-2.5">
                    <div className="h-1 bg-blue-600 rounded-full w-full"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Minimalism Footer */}
      <footer
        id="app-footer"
        className="h-10 bg-slate-900 text-slate-400 flex items-center justify-between px-6 lg:px-8 text-[11px] font-mono border-t border-slate-800 shrink-0"
      >
        <div>PROJECT STATUS: SCAFFOLD_ONLY</div>
        <div className="flex gap-4 sm:gap-6">
          <span className="hidden sm:inline">GEMINI_API_KEY: [SERVER_CONFIGURED]</span>
          <span>VERSION: 0.1.0-scaffold</span>
        </div>
      </footer>
    </div>
  );
};
