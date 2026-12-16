import React, { useState } from "react";
import { ChevronDown, ChevronRight, Terminal, Shield, Key } from "lucide-react";
import type { ProfileDraft, UserTurn, ProfileCompletenessReport } from "../types/profile.ts";

interface ProfileEvidenceAccordionProps {
  userId: string;
  draft: ProfileDraft;
  turns: UserTurn[];
  report: ProfileCompletenessReport;
  initialReviewAccepted: boolean;
}

export const ProfileEvidenceAccordion: React.FC<ProfileEvidenceAccordionProps> = ({
  userId,
  draft,
  turns,
  report,
  initialReviewAccepted,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  // Compile all active fact IDs with their source turns
  const factInventory: Array<{
    category: string;
    fact_id: string;
    summary: string;
    source_turn_ids: string[];
  }> = [];

  if (draft.contact_details.fact_id && draft.contact_details.data) {
    factInventory.push({
      category: "contact_details",
      fact_id: draft.contact_details.fact_id,
      summary: `${draft.contact_details.data.name || "(no name)"} • ${
        draft.contact_details.data.email || "(no email)"
      }`,
      source_turn_ids: draft.contact_details.source_turn_ids,
    });
  }

  draft.education.items.forEach((item) => {
    factInventory.push({
      category: "education",
      fact_id: item.fact_id,
      summary: `${item.qualification} (${item.institution})`,
      source_turn_ids: item.source_turn_ids,
    });
  });

  draft.skills.items.forEach((item) => {
    factInventory.push({
      category: "skills",
      fact_id: item.fact_id,
      summary: item.name,
      source_turn_ids: item.source_turn_ids,
    });
  });

  draft.experience.items.forEach((item) => {
    const heading = [item.role, item.organisation].filter(Boolean).join(" @ ");
    const fallback = [item.type, item.dates, item.description].filter(Boolean).join(" • ");
    factInventory.push({
      category: "experience",
      fact_id: item.fact_id,
      summary: heading || fallback || "Experience",
      source_turn_ids: item.source_turn_ids,
    });
  });

  draft.projects.items.forEach((item) => {
    factInventory.push({
      category: "projects",
      fact_id: item.fact_id,
      summary: item.title,
      source_turn_ids: item.source_turn_ids,
    });
  });

  draft.achievements.items.forEach((item) => {
    factInventory.push({
      category: "achievements",
      fact_id: item.fact_id,
      summary: item.title,
      source_turn_ids: item.source_turn_ids,
    });
  });

  if (draft.job_goal.fact_id && draft.job_goal.data) {
    factInventory.push({
      category: "job_goal",
      fact_id: draft.job_goal.fact_id,
      summary: draft.job_goal.data.primary_goal || "(no primary goal)",
      source_turn_ids: draft.job_goal.source_turn_ids,
    });
  }

  return (
    <div
      id="profile-evidence-container"
      className="max-w-5xl mx-auto px-4 sm:px-6 my-8"
    >
      <div className="bg-slate-900 text-slate-200 rounded-xl border border-slate-800 shadow-sm overflow-hidden">
        {/* Accordion Header */}
        <button
          id="toggle-evidence-accordion-button"
          onClick={() => setIsOpen(!isOpen)}
          className="w-full flex items-center justify-between p-4 sm:p-5 text-left hover:bg-slate-800/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <Terminal className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-xs sm:text-sm text-slate-100">
                  Profile Evidence & Provenance Inspector
                </span>
                <span className="text-[10px] bg-slate-800 text-slate-400 px-2 py-0.5 rounded font-mono">
                  Development / Audit View
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Session: <span className="font-mono text-slate-300">{userId || "Not initialized"}</span> •{" "}
                {turns.length} Turn(s) • {factInventory.length} Active Fact(s)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-slate-400">
            <span className="text-xs font-mono">{isOpen ? "Collapse" : "Expand"}</span>
            {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </div>
        </button>

        {/* Collapsible Content */}
        {isOpen && (
          <div className="p-4 sm:p-6 border-t border-slate-800 space-y-6 font-mono text-xs">
            {/* Session Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-slate-950 p-3 rounded border border-slate-800">
                <span className="text-slate-500 text-[10px] block mb-1">USER_ID</span>
                <span className="text-emerald-400 break-all">{userId}</span>
              </div>
              <div className="bg-slate-950 p-3 rounded border border-slate-800">
                <span className="text-slate-500 text-[10px] block mb-1">INITIAL_REVIEW_ACCEPTED</span>
                <span className={initialReviewAccepted ? "text-emerald-400 font-bold" : "text-amber-400"}>
                  {String(initialReviewAccepted)}
                </span>
              </div>
              <div className="bg-slate-950 p-3 rounded border border-slate-800">
                <span className="text-slate-500 text-[10px] block mb-1">DETERMINISTIC_COMPLETENESS</span>
                <span className={report.complete ? "text-emerald-400 font-bold" : "text-amber-400"}>
                  {report.complete ? "100% (Complete)" : `Incomplete (${report.unresolved_categories.length} left)`}
                </span>
              </div>
            </div>

            {/* User Turns Ledger */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-slate-400 text-xs font-bold uppercase tracking-wider">
                  User Turns Ledger ({turns.length})
                </span>
                <span className="text-[10px] text-slate-500">Immutable Evidence Inputs</span>
              </div>
              <div className="space-y-2">
                {turns.length === 0 ? (
                  <p className="text-slate-600 text-xs italic">No user turns recorded yet.</p>
                ) : (
                  turns.map((turn, idx) => (
                    <div
                      key={turn.turn_id}
                      className="bg-slate-950 p-3 rounded border border-slate-800 space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2">
                          <span className="text-slate-500">#{idx + 1}</span>
                          <span className="text-blue-400 font-semibold">{turn.turn_id}</span>
                          <span className="px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 text-[10px]">
                            {turn.turn_type}
                          </span>
                        </div>
                        <span className="text-slate-500 text-[10px]">{turn.timestamp}</span>
                      </div>
                      <p className="text-slate-300 font-sans text-xs whitespace-pre-wrap leading-relaxed">
                        "{turn.raw_text}"
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Fact Inventory & Provenance Mapping */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-slate-400 text-xs font-bold uppercase tracking-wider">
                  Fact Inventory & Provenance ({factInventory.length})
                </span>
                <span className="text-[10px] text-slate-500">
                  Every fact strictly bound to source_turn_ids
                </span>
              </div>
              <div className="space-y-1.5">
                {factInventory.length === 0 ? (
                  <p className="text-slate-600 text-xs italic">No facts extracted yet.</p>
                ) : (
                  factInventory.map((fact) => (
                    <div
                      key={fact.fact_id}
                      className="bg-slate-950 p-2.5 rounded border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-amber-400 font-semibold">{fact.fact_id}</span>
                        <span className="text-slate-500">[{fact.category}]</span>
                        <span className="text-slate-300 font-sans">{fact.summary}</span>
                      </div>
                      <div className="flex items-center gap-1 text-[10px]">
                        <span className="text-slate-500">Provenance:</span>
                        {fact.source_turn_ids.map((tid) => (
                          <span
                            key={tid}
                            className="bg-slate-800 text-emerald-400 px-1.5 py-0.5 rounded"
                          >
                            {tid}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* 7 Section Statuses */}
            <div>
              <span className="text-slate-400 text-xs font-bold uppercase tracking-wider block mb-2">
                Category Status Summary
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                {Object.entries(report.categories).map(([catName, catInfo]) => {
                  const info = catInfo as { status: string; resolved: boolean };
                  return (
                    <div
                      key={catName}
                      className="bg-slate-950 p-2 rounded border border-slate-800 flex flex-col justify-between"
                    >
                      <span className="text-slate-400 capitalize">{catName.replace("_", " ")}</span>
                      <span
                        className={`font-semibold mt-1 ${
                          info.resolved ? "text-emerald-400" : "text-amber-400"
                        }`}
                      >
                        {info.status} {info.resolved ? "(Resolved)" : "(Unresolved)"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
