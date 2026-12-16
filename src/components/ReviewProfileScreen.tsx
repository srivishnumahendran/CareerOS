import React, { useState } from "react";
import {
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Plus,
  Trash2,
  Edit2,
  Ban,
  ArrowRight,
  ShieldCheck,
  Check,
  Sparkles,
} from "lucide-react";
import type { ProfileDraft, ProfileCompletenessReport } from "../types/profile.ts";

interface ReviewProfileScreenProps {
  userId: string;
  draft: ProfileDraft;
  report: ProfileCompletenessReport;
  onRefresh: () => void;
  onAcceptReview: () => void;
  isAccepting: boolean;
  initialReviewAccepted: boolean;
  onBackToIntro: () => void;
}

export const ReviewProfileScreen: React.FC<ReviewProfileScreenProps> = ({
  userId,
  draft,
  report,
  onRefresh,
  onAcceptReview,
  isAccepting,
  initialReviewAccepted,
  onBackToIntro,
}) => {
  // Modal / Form state for additions and edits
  const [activeModal, setActiveModal] = useState<{
    section: string;
    mode: "add" | "edit";
    factId?: string;
    initialData?: any;
  } | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Form field states
  const [contactForm, setContactForm] = useState({
    name: draft.contact_details.data?.name || "",
    email: draft.contact_details.data?.email || "",
    phone: draft.contact_details.data?.phone || "",
    location: draft.contact_details.data?.location || "",
  });

  const [jobGoalForm, setJobGoalForm] = useState({
    primary_goal: draft.job_goal.data?.primary_goal || "",
    supporting_preferences: draft.job_goal.data?.supporting_preferences?.join(", ") || "",
  });

  const [eduForm, setEduForm] = useState({
    qualification: "",
    institution: "",
    location: "",
    dates: "",
    details: "",
  });

  const [skillForm, setSkillForm] = useState({ name: "" });

  const [expForm, setExpForm] = useState({
    role: "",
    organisation: "",
    type: "",
    dates: "",
    description: "",
  });

  const [projForm, setProjForm] = useState({
    title: "",
    context: "",
    description: "",
    technologies: "",
  });

  const [achForm, setAchForm] = useState({
    title: "",
    context: "",
  });

  // Call correction endpoint
  const sendCorrection = async (
    action: string,
    section: string,
    fact_id?: string,
    data?: any,
    raw_statement?: string
  ) => {
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/profile/${userId}/correction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          section,
          fact_id,
          data,
          raw_statement,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || "Failed to apply correction.");
      }
      setActiveModal(null);
      onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setActionLoading(false);
    }
  };

  // Status Badge Component
  const renderStatusBadge = (status: "provided" | "unknown" | "confirmed_none") => {
    if (status === "provided") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Provided</span>
        </span>
      );
    }
    if (status === "confirmed_none") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300">
          <Ban className="w-3.5 h-3.5" />
          <span>Confirmed None</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
        <HelpCircle className="w-3.5 h-3.5" />
        <span>Not provided yet (Unknown)</span>
      </span>
    );
  };

  return (
    <div id="review-profile-screen" className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      {/* Top Banner */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-bold text-blue-600 uppercase tracking-wider">
                Step 2 • Evidence Verification
              </span>
              {initialReviewAccepted && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                  <Check className="w-3 h-3" /> Initial Review Accepted
                </span>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Review Extracted Profile Facts
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              These facts were extracted strictly from what you explicitly said.
              Review, edit, add missing facts, or confirm empty sections before continuing.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              id="back-to-intro-button"
              onClick={onBackToIntro}
              className="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Back to Intro
            </button>
            <button
              id="accept-current-facts-button"
              disabled={isAccepting}
              onClick={onAcceptReview}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Accept Current Facts & Continue</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Completeness Summary Banner */}
        <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700">Deterministic Completeness:</span>
            {report.complete ? (
              <span className="text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                100% Complete (All 7 categories resolved)
              </span>
            ) : (
              <span className="text-amber-800 font-bold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                Incomplete ({report.unresolved_categories.length} category unresolved:{" "}
                {report.unresolved_categories.join(", ")})
              </span>
            )}
          </div>
          <span className="text-slate-400">
            Accepting review does not lock profile; agent completion occurs in P05.
          </span>
        </div>
      </div>

      {actionError && (
        <div className="mb-6 p-4 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            onClick={() => setActionError(null)}
            className="text-xs font-bold text-rose-600 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 7 Section Cards */}
      <div className="space-y-6">
        {/* 1. Contact Details */}
        <section
          id="section-contact-details"
          className="bg-white rounded-xl border border-slate-200 shadow-xs p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <h3 className="text-base font-bold text-slate-900">1. Contact Details</h3>
              {renderStatusBadge(draft.contact_details.status)}
            </div>
            <button
              id="edit-contact-button"
              onClick={() => {
                setContactForm({
                  name: draft.contact_details.data?.name || "",
                  email: draft.contact_details.data?.email || "",
                  phone: draft.contact_details.data?.phone || "",
                  location: draft.contact_details.data?.location || "",
                });
                setActiveModal({ section: "contact_details", mode: "edit" });
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>Edit Contact</span>
            </button>
          </div>

          {draft.contact_details.status === "unknown" && !draft.contact_details.data?.name && (
            <p className="text-xs text-slate-500 italic">Not provided yet.</p>
          )}

          {draft.contact_details.data && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-lg border border-slate-100">
              <div>
                <span className="text-slate-400 font-medium block mb-0.5">Full Name:</span>
                <span className="font-semibold text-slate-800">
                  {draft.contact_details.data.name || (
                    <span className="text-amber-600 font-normal italic">Missing (Required)</span>
                  )}
                </span>
              </div>
              <div>
                <span className="text-slate-400 font-medium block mb-0.5">Email Address:</span>
                <span className="font-semibold text-slate-800">
                  {draft.contact_details.data.email || (
                    <span className="text-amber-600 font-normal italic">Missing (Required)</span>
                  )}
                </span>
              </div>
              {draft.contact_details.data.phone && (
                <div>
                  <span className="text-slate-400 font-medium block mb-0.5">Phone:</span>
                  <span className="text-slate-700">{draft.contact_details.data.phone}</span>
                </div>
              )}
              {draft.contact_details.data.location && (
                <div>
                  <span className="text-slate-400 font-medium block mb-0.5">Location:</span>
                  <span className="text-slate-700">{draft.contact_details.data.location}</span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 2. Education */}
        <section
          id="section-education"
          className="bg-white rounded-xl border border-slate-200 shadow-xs p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <h3 className="text-base font-bold text-slate-900">2. Education</h3>
              {renderStatusBadge(draft.education.status)}
            </div>
            <div className="flex items-center gap-2">
              {draft.education.status !== "confirmed_none" && draft.education.items.length === 0 && (
                <button
                  id="mark-none-education-button"
                  onClick={() => {
                    sendCorrection("mark_none", "education", undefined, undefined, "User confirmed no education");
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded border border-slate-300 text-slate-600 hover:bg-slate-50 transition-colors"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>I have none to add</span>
                </button>
              )}
              <button
                id="add-education-button"
                onClick={() => {
                  setEduForm({ qualification: "", institution: "", location: "", dates: "", details: "" });
                  setActiveModal({ section: "education", mode: "add" });
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Education</span>
              </button>
            </div>
          </div>

          {draft.education.status === "confirmed_none" && (
            <p className="text-xs text-slate-500 italic bg-slate-50 p-3 rounded-lg border border-slate-100">
              Confirmed none: User explicitly confirmed having no education history.
            </p>
          )}

          {draft.education.status === "unknown" && (
            <p className="text-xs text-slate-500 italic">Not provided yet.</p>
          )}

          {draft.education.items.length > 0 && (
            <div className="space-y-2">
              {draft.education.items.map((item) => (
                <div
                  key={item.fact_id}
                  id={`edu-item-${item.fact_id}`}
                  className="flex items-start justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-800 text-sm block">
                      {item.qualification}
                    </span>
                    <span className="text-slate-600 font-medium block">{item.institution}</span>
                    {[item.location, item.dates].filter(Boolean).length > 0 && (
                      <span className="text-slate-500 block mt-0.5">
                        {[item.location, item.dates].filter(Boolean).join(" • ")}
                      </span>
                    )}
                    {item.details && (
                      <span className="text-slate-500 block mt-0.5">{item.details}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        setEduForm({
                          qualification: item.qualification,
                          institution: item.institution,
                          location: item.location || "",
                          dates: item.dates || "",
                          details: item.details || "",
                        });
                        setActiveModal({
                          section: "education",
                          mode: "edit",
                          factId: item.fact_id,
                          initialData: item,
                        });
                      }}
                      className="p-1 text-slate-500 hover:text-blue-600 rounded"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        sendCorrection(
                          "remove_fact",
                          "education",
                          item.fact_id,
                          undefined,
                          `User removed education ${item.qualification}`
                        )
                      }
                      className="p-1 text-slate-400 hover:text-rose-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. Skills */}
        <section
          id="section-skills"
          className="bg-white rounded-xl border border-slate-200 shadow-xs p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <h3 className="text-base font-bold text-slate-900">3. Skills</h3>
              {renderStatusBadge(draft.skills.status)}
            </div>
            <div className="flex items-center gap-2">
              {draft.skills.status !== "confirmed_none" && draft.skills.items.length === 0 && (
                <button
                  id="mark-none-skills-button"
                  onClick={() => {
                    sendCorrection("mark_none", "skills", undefined, undefined, "User confirmed no skills");
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded border border-slate-300 text-slate-600 hover:bg-slate-50 transition-colors"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>I have none to add</span>
                </button>
              )}
              <button
                id="add-skill-button"
                onClick={() => {
                  setSkillForm({ name: "" });
                  setActiveModal({ section: "skills", mode: "add" });
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Skill</span>
              </button>
            </div>
          </div>

          {draft.skills.status === "confirmed_none" && (
            <p className="text-xs text-slate-500 italic bg-slate-50 p-3 rounded-lg border border-slate-100">
              Confirmed none: User explicitly confirmed having no specific technical skills to list.
            </p>
          )}

          {draft.skills.status === "unknown" && (
            <p className="text-xs text-slate-500 italic">Not provided yet.</p>
          )}

          {draft.skills.items.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {draft.skills.items.map((skill) => (
                <div
                  key={skill.fact_id}
                  id={`skill-tag-${skill.fact_id}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-100 text-slate-800 rounded-md text-xs font-medium border border-slate-200"
                >
                  <span>{skill.name}</span>
                  <button
                    onClick={() => {
                      setSkillForm({ name: skill.name });
                      setActiveModal({
                        section: "skills",
                        mode: "edit",
                        factId: skill.fact_id,
                        initialData: skill,
                      });
                    }}
                    className="text-slate-400 hover:text-blue-600"
                  >
                    <Edit2 className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() =>
                      sendCorrection(
                        "remove_fact",
                        "skills",
                        skill.fact_id,
                        undefined,
                        `User removed skill ${skill.name}`
                      )
                    }
                    className="text-slate-400 hover:text-rose-600 ml-0.5"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 4. Experience */}
        <section
          id="section-experience"
          className="bg-white rounded-xl border border-slate-200 shadow-xs p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <h3 className="text-base font-bold text-slate-900">4. Experience</h3>
              {renderStatusBadge(draft.experience.status)}
            </div>
            <div className="flex items-center gap-2">
              {draft.experience.status !== "confirmed_none" && draft.experience.items.length === 0 && (
                <button
                  id="mark-none-experience-button"
                  onClick={() => {
                    sendCorrection("mark_none", "experience", undefined, undefined, "User confirmed no experience");
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded border border-slate-300 text-slate-600 hover:bg-slate-50 transition-colors"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>I have none to add</span>
                </button>
              )}
              <button
                id="add-experience-button"
                onClick={() => {
                  setExpForm({ role: "", organisation: "", type: "", dates: "", description: "" });
                  setActiveModal({ section: "experience", mode: "add" });
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Experience</span>
              </button>
            </div>
          </div>

          {draft.experience.status === "confirmed_none" && (
            <p className="text-xs text-slate-500 italic bg-slate-50 p-3 rounded-lg border border-slate-100">
              Confirmed none: User explicitly confirmed having no previous employment or formal internship experience.
            </p>
          )}

          {draft.experience.status === "unknown" && (
            <p className="text-xs text-slate-500 italic">Not provided yet.</p>
          )}

          {draft.experience.items.length > 0 && (
            <div className="space-y-2">
              {draft.experience.items.map((exp) => (
                <div
                  key={exp.fact_id}
                  id={`exp-item-${exp.fact_id}`}
                  className="flex items-start justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-800 text-sm block">
                      {[exp.role, exp.organisation].filter(Boolean).join(" — ") || "Experience"}
                    </span>
                    {[exp.type, exp.dates].filter(Boolean).length > 0 && (
                      <span className="text-slate-500 block mt-0.5">
                        {[exp.type, exp.dates].filter(Boolean).join(" • ")}
                      </span>
                    )}
                    {exp.description && (
                      <p className="text-slate-600 mt-1 leading-relaxed">{exp.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        setExpForm({
                          role: exp.role || "",
                          organisation: exp.organisation || "",
                          type: exp.type || "",
                          dates: exp.dates || "",
                          description: exp.description || "",
                        });
                        setActiveModal({
                          section: "experience",
                          mode: "edit",
                          factId: exp.fact_id,
                          initialData: exp,
                        });
                      }}
                      className="p-1 text-slate-500 hover:text-blue-600 rounded"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        sendCorrection(
                          "remove_fact",
                          "experience",
                          exp.fact_id,
                          undefined,
                          `User removed experience ${exp.role}`
                        )
                      }
                      className="p-1 text-slate-400 hover:text-rose-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 5. Projects */}
        <section
          id="section-projects"
          className="bg-white rounded-xl border border-slate-200 shadow-xs p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <h3 className="text-base font-bold text-slate-900">5. Projects</h3>
              {renderStatusBadge(draft.projects.status)}
            </div>
            <div className="flex items-center gap-2">
              {draft.projects.status !== "confirmed_none" && draft.projects.items.length === 0 && (
                <button
                  id="mark-none-projects-button"
                  onClick={() => {
                    sendCorrection("mark_none", "projects", undefined, undefined, "User confirmed no projects");
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded border border-slate-300 text-slate-600 hover:bg-slate-50 transition-colors"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>I have none to add</span>
                </button>
              )}
              <button
                id="add-project-button"
                onClick={() => {
                  setProjForm({ title: "", context: "", description: "", technologies: "" });
                  setActiveModal({ section: "projects", mode: "add" });
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Project</span>
              </button>
            </div>
          </div>

          {draft.projects.status === "confirmed_none" && (
            <p className="text-xs text-slate-500 italic bg-slate-50 p-3 rounded-lg border border-slate-100">
              Confirmed none: User explicitly confirmed having no projects.
            </p>
          )}

          {draft.projects.status === "unknown" && (
            <p className="text-xs text-slate-500 italic">Not provided yet.</p>
          )}

          {draft.projects.items.length > 0 && (
            <div className="space-y-2">
              {draft.projects.items.map((proj) => (
                <div
                  key={proj.fact_id}
                  id={`proj-item-${proj.fact_id}`}
                  className="flex items-start justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-800 text-sm block">{proj.title}</span>
                    {proj.context && (
                      <span className="text-slate-500 block mt-0.5">{proj.context}</span>
                    )}
                    {proj.description && (
                      <p className="text-slate-600 mt-0.5 leading-relaxed">{proj.description}</p>
                    )}
                    {proj.technologies && proj.technologies.length > 0 && (
                      <span className="text-slate-400 block mt-1">
                        Tech: {proj.technologies.join(", ")}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        setProjForm({
                          title: proj.title,
                          context: proj.context || "",
                          description: proj.description || "",
                          technologies: proj.technologies?.join(", ") || "",
                        });
                        setActiveModal({
                          section: "projects",
                          mode: "edit",
                          factId: proj.fact_id,
                          initialData: proj,
                        });
                      }}
                      className="p-1 text-slate-500 hover:text-blue-600 rounded"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        sendCorrection(
                          "remove_fact",
                          "projects",
                          proj.fact_id,
                          undefined,
                          `User removed project ${proj.title}`
                        )
                      }
                      className="p-1 text-slate-400 hover:text-rose-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 6. Achievements */}
        <section
          id="section-achievements"
          className="bg-white rounded-xl border border-slate-200 shadow-xs p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <h3 className="text-base font-bold text-slate-900">6. Achievements</h3>
              {renderStatusBadge(draft.achievements.status)}
            </div>
            <div className="flex items-center gap-2">
              {draft.achievements.status !== "confirmed_none" && draft.achievements.items.length === 0 && (
                <button
                  id="mark-none-achievements-button"
                  onClick={() => {
                    sendCorrection("mark_none", "achievements", undefined, undefined, "User confirmed no achievements");
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded border border-slate-300 text-slate-600 hover:bg-slate-50 transition-colors"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>I have none to add</span>
                </button>
              )}
              <button
                id="add-achievement-button"
                onClick={() => {
                  setAchForm({ title: "", context: "" });
                  setActiveModal({ section: "achievements", mode: "add" });
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Achievement</span>
              </button>
            </div>
          </div>

          {draft.achievements.status === "confirmed_none" && (
            <p className="text-xs text-slate-500 italic bg-slate-50 p-3 rounded-lg border border-slate-100">
              Confirmed none: User explicitly confirmed having no awards or formal achievements.
            </p>
          )}

          {draft.achievements.status === "unknown" && (
            <p className="text-xs text-slate-500 italic">Not provided yet.</p>
          )}

          {draft.achievements.items.length > 0 && (
            <div className="space-y-2">
              {draft.achievements.items.map((ach) => (
                <div
                  key={ach.fact_id}
                  id={`ach-item-${ach.fact_id}`}
                  className="flex items-start justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-800 text-sm block">{ach.title}</span>
                    {ach.context && (
                      <p className="text-slate-600 mt-0.5 leading-relaxed">{ach.context}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        setAchForm({
                          title: ach.title,
                          context: ach.context || "",
                        });
                        setActiveModal({
                          section: "achievements",
                          mode: "edit",
                          factId: ach.fact_id,
                          initialData: ach,
                        });
                      }}
                      className="p-1 text-slate-500 hover:text-blue-600 rounded"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        sendCorrection(
                          "remove_fact",
                          "achievements",
                          ach.fact_id,
                          undefined,
                          `User removed achievement ${ach.title}`
                        )
                      }
                      className="p-1 text-slate-400 hover:text-rose-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 7. Job Goal */}
        <section
          id="section-job-goal"
          className="bg-white rounded-xl border border-slate-200 shadow-xs p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <h3 className="text-base font-bold text-slate-900">7. Job Goal</h3>
              {renderStatusBadge(draft.job_goal.status)}
            </div>
            <button
              id="edit-job-goal-button"
              onClick={() => {
                setJobGoalForm({
                  primary_goal: draft.job_goal.data?.primary_goal || "",
                  supporting_preferences: draft.job_goal.data?.supporting_preferences?.join(", ") || "",
                });
                setActiveModal({ section: "job_goal", mode: "edit" });
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>Edit Job Goal</span>
            </button>
          </div>

          {draft.job_goal.status === "unknown" && !draft.job_goal.data?.primary_goal && (
            <p className="text-xs text-slate-500 italic">Not provided yet.</p>
          )}

          {draft.job_goal.data && (
            <div className="bg-slate-50 p-4 rounded-lg border border-slate-100 text-xs space-y-2">
              <div>
                <span className="text-slate-400 font-medium block mb-0.5">Primary Target Role:</span>
                <span className="font-semibold text-slate-800 text-sm">
                  {draft.job_goal.data.primary_goal || (
                    <span className="text-amber-600 font-normal italic">Missing (Required)</span>
                  )}
                </span>
              </div>
              {draft.job_goal.data.supporting_preferences && draft.job_goal.data.supporting_preferences.length > 0 && (
                <div>
                  <span className="text-slate-400 font-medium block mb-0.5">Supporting Preferences:</span>
                  <span className="text-slate-700">
                    {draft.job_goal.data.supporting_preferences.join(", ")}
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Modal Dialog for Add/Edit operations */}
      {activeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg p-6">
            <h3 className="text-lg font-bold text-slate-900 mb-4 capitalize">
              {activeModal.mode} {activeModal.section.replace("_", " ")}
            </h3>

            {/* Contact Details Form */}
            {activeModal.section === "contact_details" && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Full Name</label>
                  <input
                    type="text"
                    value={contactForm.name}
                    onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Sarah Chen"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Email Address</label>
                  <input
                    type="email"
                    value={contactForm.email}
                    onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. sarah@example.com"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Phone (Optional)</label>
                  <input
                    type="text"
                    value={contactForm.phone}
                    onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Location (Optional)</label>
                  <input
                    type="text"
                    value={contactForm.location}
                    onChange={(e) => setContactForm({ ...contactForm, location: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                  />
                </div>
              </div>
            )}

            {/* Education Form */}
            {activeModal.section === "education" && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Qualification</label>
                  <input
                    type="text"
                    value={eduForm.qualification}
                    onChange={(e) => setEduForm({ ...eduForm, qualification: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Bachelor of Science"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Institution</label>
                  <input
                    type="text"
                    value={eduForm.institution}
                    onChange={(e) => setEduForm({ ...eduForm, institution: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. University of California"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Location (Optional)</label>
                  <input
                    type="text"
                    value={eduForm.location}
                    onChange={(e) => setEduForm({ ...eduForm, location: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Dates / Study Period (Optional)</label>
                  <input
                    type="text"
                    value={eduForm.dates}
                    onChange={(e) => setEduForm({ ...eduForm, dates: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Details (Optional)</label>
                  <textarea
                    rows={2}
                    value={eduForm.details}
                    onChange={(e) => setEduForm({ ...eduForm, details: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                  />
                </div>
              </div>
            )}

            {/* Skill Form */}
            {activeModal.section === "skills" && (
              <div className="text-xs">
                <label className="font-semibold text-slate-700 block mb-1">Skill Name</label>
                <input
                  type="text"
                  value={skillForm.name}
                  onChange={(e) => setSkillForm({ name: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded"
                  placeholder="e.g. Python, Docker, React"
                />
              </div>
            )}

            {/* Experience Form */}
            {activeModal.section === "experience" && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Role / Job Title</label>
                  <input
                    type="text"
                    value={expForm.role}
                    onChange={(e) => setExpForm({ ...expForm, role: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Software Engineering Intern"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Organisation / Company</label>
                  <input
                    type="text"
                    value={expForm.organisation}
                    onChange={(e) => setExpForm({ ...expForm, organisation: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Acme Corp"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Experience Type (Optional)</label>
                  <input
                    type="text"
                    value={expForm.type}
                    onChange={(e) => setExpForm({ ...expForm, type: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Internship, Casual, Volunteer"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Dates / Duration (Optional)</label>
                  <input
                    type="text"
                    value={expForm.dates}
                    onChange={(e) => setExpForm({ ...expForm, dates: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Jun–Aug 2026"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Description (Optional)</label>
                  <textarea
                    rows={3}
                    value={expForm.description}
                    onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="Key responsibilities and outcomes"
                  />
                </div>
              </div>
            )}

            {/* Project Form */}
            {activeModal.section === "projects" && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Project Title</label>
                  <input
                    type="text"
                    value={projForm.title}
                    onChange={(e) => setProjForm({ ...projForm, title: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Personal Portfolio"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Context (Optional)</label>
                  <input
                    type="text"
                    value={projForm.context}
                    onChange={(e) => setProjForm({ ...projForm, context: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Final-year project"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Description (Optional)</label>
                  <textarea
                    rows={3}
                    value={projForm.description}
                    onChange={(e) => setProjForm({ ...projForm, description: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Technologies (comma separated)</label>
                  <input
                    type="text"
                    value={projForm.technologies}
                    onChange={(e) => setProjForm({ ...projForm, technologies: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. React, Tailwind, Vite"
                  />
                </div>
              </div>
            )}

            {/* Achievement Form */}
            {activeModal.section === "achievements" && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Title / Honor</label>
                  <input
                    type="text"
                    value={achForm.title}
                    onChange={(e) => setAchForm({ ...achForm, title: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Hackathon Winner 2024"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Context (Optional)</label>
                  <textarea
                    rows={2}
                    value={achForm.context}
                    onChange={(e) => setAchForm({ ...achForm, context: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                  />
                </div>
              </div>
            )}

            {/* Job Goal Form */}
            {activeModal.section === "job_goal" && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Primary Target Role</label>
                  <input
                    type="text"
                    value={jobGoalForm.primary_goal}
                    onChange={(e) => setJobGoalForm({ ...jobGoalForm, primary_goal: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Junior Frontend Engineer"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Supporting Preferences (comma separated, optional)</label>
                  <input
                    type="text"
                    value={jobGoalForm.supporting_preferences}
                    onChange={(e) => setJobGoalForm({ ...jobGoalForm, supporting_preferences: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded"
                    placeholder="e.g. Sydney, Remote, Computer Vision"
                  />
                </div>
              </div>
            )}

            {/* Modal Actions */}
            <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="px-3 py-1.5 rounded text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => {
                  if (activeModal.section === "contact_details") {
                    sendCorrection(
                      "update_contact",
                      "contact_details",
                      undefined,
                      contactForm,
                      `User updated contact: ${contactForm.name}, ${contactForm.email}`
                    );
                  } else if (activeModal.section === "education") {
                    if (activeModal.mode === "add") {
                      sendCorrection(
                        "add_fact",
                        "education",
                        undefined,
                        eduForm,
                        `User added education ${eduForm.qualification}`
                      );
                    } else {
                      sendCorrection(
                        "update_fact",
                        "education",
                        activeModal.factId,
                        eduForm,
                        `User updated education ${eduForm.qualification}`
                      );
                    }
                  } else if (activeModal.section === "skills") {
                    if (activeModal.mode === "add") {
                      sendCorrection(
                        "add_fact",
                        "skills",
                        undefined,
                        skillForm,
                        `User added skill ${skillForm.name}`
                      );
                    } else {
                      sendCorrection(
                        "update_fact",
                        "skills",
                        activeModal.factId,
                        skillForm,
                        `User updated skill ${skillForm.name}`
                      );
                    }
                  } else if (activeModal.section === "experience") {
                    if (activeModal.mode === "add") {
                      sendCorrection(
                        "add_fact",
                        "experience",
                        undefined,
                        expForm,
                        `User added experience ${expForm.role}`
                      );
                    } else {
                      sendCorrection(
                        "update_fact",
                        "experience",
                        activeModal.factId,
                        expForm,
                        `User updated experience ${expForm.role}`
                      );
                    }
                  } else if (activeModal.section === "projects") {
                    const techArray = projForm.technologies
                      ? projForm.technologies.split(",").map((t) => t.trim()).filter((t) => t.length > 0)
                      : [];
                    const pData = { ...projForm, technologies: techArray };
                    if (activeModal.mode === "add") {
                      sendCorrection(
                        "add_fact",
                        "projects",
                        undefined,
                        pData,
                        `User added project ${projForm.title}`
                      );
                    } else {
                      sendCorrection(
                        "update_fact",
                        "projects",
                        activeModal.factId,
                        pData,
                        `User updated project ${projForm.title}`
                      );
                    }
                  } else if (activeModal.section === "achievements") {
                    if (activeModal.mode === "add") {
                      sendCorrection(
                        "add_fact",
                        "achievements",
                        undefined,
                        achForm,
                        `User added achievement ${achForm.title}`
                      );
                    } else {
                      sendCorrection(
                        "update_fact",
                        "achievements",
                        activeModal.factId,
                        achForm,
                        `User updated achievement ${achForm.title}`
                      );
                    }
                  } else if (activeModal.section === "job_goal") {
                    const preferences = jobGoalForm.supporting_preferences
                      ? jobGoalForm.supporting_preferences.split(",").map((r) => r.trim()).filter((r) => r.length > 0)
                      : [];
                    sendCorrection(
                      "update_job_goal",
                      "job_goal",
                      undefined,
                      {
                        primary_goal: jobGoalForm.primary_goal,
                        supporting_preferences: preferences.length ? preferences : undefined,
                      },
                      `User updated job goal: ${jobGoalForm.primary_goal}`
                    );
                  }
                }}
                className="px-4 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {actionLoading ? "Saving..." : "Save Evidence"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
