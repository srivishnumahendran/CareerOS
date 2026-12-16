import React, { useState, useEffect, useRef } from "react";
import {
  Bot,
  User,
  Send,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldCheck,
  ArrowRight,
  RefreshCw,
  Hash,
  Terminal,
} from "lucide-react";
import type { ProfileDraft, ProfileCompletenessReport, ConfirmedProfile, UserTurn } from "../types/profile.ts";
import type { AgentState, AgentTraceEvent } from "../types/agent.ts";

interface AgentChatScreenProps {
  userId: string;
  draft: ProfileDraft;
  report: ProfileCompletenessReport;
  turns?: UserTurn[];
  onProfileConfirmed: (confirmed: ConfirmedProfile) => void;
  onProceedToJobs: () => void;
  onStateUpdated?: () => void;
}

export const AgentChatScreen: React.FC<AgentChatScreenProps> = ({
  userId,
  draft,
  report,
  turns = [],
  onProfileConfirmed,
  onProceedToJobs,
  onStateUpdated,
}) => {
  const [agentState, setAgentState] = useState<AgentState | null>(null);
  const [userAnswer, setUserAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmedProfile, setConfirmedProfile] = useState<ConfirmedProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"chat" | "trace">("chat");

  const chatEndRef = useRef<HTMLDivElement>(null);
  const initialRunRequestedRef = useRef(false);

  const categoryLabel = (category?: string) => {
    if (!category) return null;
    const labels: Record<string, string> = {
      contact_details: "Contact Details",
      education: "Education",
      skills: "Skills",
      experience: "Experience",
      projects: "Projects",
      achievements: "Achievements",
      job_goal: "Job Goal",
    };
    return labels[category] || category.replaceAll("_", " ");
  };

  // Poll or fetch agent state on mount
  const fetchAgentState = async () => {
    try {
      const res = await fetch(`/api/agent/${userId}/state`);
      if (res.ok) {
        const state: AgentState = await res.json();
        setAgentState(state);
      }
    } catch (e) {
      console.error("Failed to fetch agent state:", e);
    }
  };

  // Check if profile is already confirmed
  const checkConfirmedProfile = async () => {
    try {
      const res = await fetch(`/api/profile/${userId}/confirmed`);
      if (res.ok) {
        const data = await res.json();
        if (data.confirmed_profile) {
          setConfirmedProfile(data.confirmed_profile);
          onProfileConfirmed(data.confirmed_profile);
        }
      }
    } catch {
      // Not confirmed yet, normal
    }
  };

  useEffect(() => {
    initialRunRequestedRef.current = false;
    fetchAgentState();
    checkConfirmedProfile();
  }, [userId]);

  // If agent has no state or is idle, run one initial loop turn. React development
  // StrictMode can invoke effects more than once, so guard the request locally as well as
  // using the server-side per-user run queue.
  useEffect(() => {
    if (agentState && agentState.status === "idle" && !confirmedProfile && !initialRunRequestedRef.current) {
      initialRunRequestedRef.current = true;
      void triggerAgentRun().finally(() => {
        initialRunRequestedRef.current = false;
      });
    }
  }, [agentState, confirmedProfile]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [agentState?.trace, agentState?.last_question]);

  const triggerAgentRun = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/agent/${userId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to run agent");
      }
      const state: AgentState = await res.json();
      setAgentState(state);
      onStateUpdated?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleSendAnswer = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!userAnswer.trim() || loading) return;

    setLoading(true);
    setError(null);
    const text = userAnswer.trim();
    setUserAnswer("");

    try {
      const res = await fetch(`/api/agent/${userId}/user-turn`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answer: text }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to send answer");
      }
      const state: AgentState = await res.json();
      setAgentState(state);
      onStateUpdated?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleLockProfile = async () => {
    setConfirming(true);
    setError(null);
    try {
      const res = await fetch(`/api/profile/${userId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to confirm profile");
      }
      const data = await res.json();
      setConfirmedProfile(data.confirmed_profile);
      onProfileConfirmed(data.confirmed_profile);
      onStateUpdated?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setConfirming(false);
    }
  };

  // Compile question & answers history from both agent trace and UserTurns
  const conversationMessages: Array<{
    id: string;
    role: "agent" | "user";
    text: string;
    timestamp: string;
  }> = [];

  if (agentState) {
    for (let i = 0; i < agentState.trace.length; i++) {
      const step = agentState.trace[i];
      if (step.action.type === "ask_user") {
        conversationMessages.push({
          id: `step-${step.step}-ask`,
          role: "agent",
          text: step.action.question,
          timestamp: step.timestamp,
        });
      } else if (step.action.type === "final_answer") {
        conversationMessages.push({
          id: `step-${step.step}-final`,
          role: "agent",
          text: step.action.message,
          timestamp: step.timestamp,
        });
      }
    }
  }

  // Include user turns
  if (turns && turns.length > 0) {
    for (const turn of turns) {
      if (turn.turn_type === "follow_up" || turn.turn_type === "correction") {
        conversationMessages.push({
          id: turn.turn_id,
          role: "user",
          text: turn.raw_text,
          timestamp: turn.timestamp,
        });
      }
    }
  }

  // Chronologically sort all messages
  conversationMessages.sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  const isComplete = report.complete || confirmedProfile !== null;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 pb-6 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">
              Autonomous Evidence Agent
            </span>
            {confirmedProfile ? (
              <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                <ShieldCheck className="w-3.5 h-3.5" />
                Evidence Locked
              </span>
            ) : (
              <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                <Clock className="w-3.5 h-3.5" />
                Step {agentState?.step_count || 0}/12
              </span>
            )}
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Autonomous Follow-up & Evidence Completion
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            The agent chooses validated Actions, executes registered tools, records Observations, and uses deterministic completeness to decide what remains unresolved.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {confirmedProfile ? (
            <button
              onClick={onProceedToJobs}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 shadow-sm transition-colors text-sm"
            >
              Proceed to Job Match
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : isComplete ? (
            <button
              onClick={handleLockProfile}
              disabled={confirming}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700 shadow-sm transition-colors text-sm disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {confirming ? "Locking Profile..." : "Lock & Confirm Profile"}
            </button>
          ) : null}
        </div>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {agentState?.status === "error" && !confirmedProfile && (
        <div className="mb-6 p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm flex items-center justify-between gap-3">
          <div>
            <div className="font-semibold">The last tool step could not be completed.</div>
            <div className="text-xs text-amber-700 mt-0.5">
              {agentState.stop_reason || "You can safely retry the pending evidence turn."}
            </div>
          </div>
          <button
            type="button"
            onClick={triggerAgentRun}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-amber-600 text-white text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Retry
          </button>
        </div>
      )}

      {/* Main Grid: Chat & Agent Trace / Completeness Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Chat or Trace */}
        <div className="lg:col-span-8 flex flex-col bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden min-h-[580px]">
          {/* Tabs */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setActiveTab("chat")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  activeTab === "chat"
                    ? "bg-white text-slate-900 shadow-sm border border-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Agent Dialogue
              </button>
              <button
                onClick={() => setActiveTab("trace")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors flex items-center gap-1 ${
                  activeTab === "trace"
                    ? "bg-white text-slate-900 shadow-sm border border-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                ReAct Trace ({agentState?.trace?.length || 0})
              </button>
            </div>

            <div className="text-xs text-slate-500 flex items-center gap-2">
              {loading && (
                <span className="flex items-center gap-1.5 text-blue-600 font-medium">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  Agent Running...
                </span>
              )}
            </div>
          </div>

          {/* Tab 1: Agent Dialogue */}
          {activeTab === "chat" && (
            <div className="flex-1 flex flex-col justify-between p-4">
              <div className="space-y-4 overflow-y-auto max-h-[440px] pr-2">
                {conversationMessages.length === 0 && !loading && (
                  <div className="text-center py-12 text-slate-500 text-sm">
                    <Bot className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                    Agent is initializing reasoning loop...
                  </div>
                )}

                {conversationMessages.map((msg, i) => (
                  <div
                    key={i}
                    className={`flex items-start gap-3 ${
                      msg.role === "user" ? "flex-row-reverse" : "flex-row"
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-white ${
                        msg.role === "agent" ? "bg-blue-600" : "bg-emerald-600"
                      }`}
                    >
                      {msg.role === "agent" ? (
                        <Bot className="w-4 h-4" />
                      ) : (
                        <User className="w-4 h-4" />
                      )}
                    </div>

                    <div
                      className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        msg.role === "agent"
                          ? "bg-slate-100 text-slate-800 rounded-tl-none border border-slate-200/70"
                          : "bg-blue-600 text-white rounded-tr-none"
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                      {msg.timestamp && (
                        <span
                          className={`block text-[10px] mt-1 ${
                            msg.role === "agent" ? "text-slate-400" : "text-blue-200"
                          }`}
                        >
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      )}
                    </div>
                  </div>
                ))}

                {confirmedProfile && (
                  <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-semibold">Profile Locked & Confirmed</h4>
                      <p className="text-xs text-emerald-700 mt-1">
                        All 7 evidence categories are deterministically verified. Profile SHA-256 hash has been sealed and cannot be mutated.
                      </p>
                      <div className="mt-2 font-mono text-[11px] bg-emerald-100/70 px-2.5 py-1 rounded text-emerald-900 break-all">
                        SHA-256: {confirmedProfile.profile_hash}
                      </div>
                    </div>
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>

              {/* Chat Input */}
              {!confirmedProfile && (
                <form onSubmit={handleSendAnswer} className="mt-4 pt-3 border-t border-slate-200">
                  {agentState?.status === "waiting_for_user" && agentState.last_asked_category && (
                    <div className="mb-2 flex items-center gap-2 text-[11px] text-slate-600">
                      <span className="font-semibold">Current category:</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100 font-semibold">
                        {categoryLabel(agentState.last_asked_category)}
                      </span>
                      <span className="text-slate-400">Short answers like “I have none” apply only to this category.</span>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={userAnswer}
                      onChange={(e) => setUserAnswer(e.target.value)}
                      placeholder={
                        agentState?.last_question
                          ? "Answer the agent's question (e.g. 'I don't have any formal experience' or enter details)..."
                          : "Type your response..."
                      }
                      disabled={loading || confirming}
                      className="flex-1 px-4 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-slate-50"
                    />
                    <button
                      type="submit"
                      disabled={loading || confirming || !userAnswer.trim()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors text-sm"
                    >
                      <Send className="w-4 h-4" />
                      Send
                    </button>
                  </div>
                  <div className="flex items-center justify-between mt-2 text-[11px] text-slate-400">
                    <span>
                      Tip: If you do not have any items for a requested section, simply state "I have none" or "No experience".
                    </span>
                    <span>ReAct Autonomous Loop</span>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Tab 2: ReAct Trace */}
          {activeTab === "trace" && (
            <div className="flex-1 p-4 overflow-y-auto max-h-[500px] font-mono text-xs space-y-3 bg-slate-900 text-slate-100">
              {agentState?.trace && agentState.trace.length > 0 ? (
                agentState.trace.map((step, idx) => (
                  <div key={idx} className="p-3 rounded bg-slate-800/80 border border-slate-700">
                    <div className="flex items-center justify-between text-slate-400 text-[10px] pb-1 border-b border-slate-700/60 mb-2">
                      <span className="font-semibold text-slate-300">STEP {step.step}</span>
                      <span className="text-slate-400">{new Date(step.timestamp).toLocaleTimeString()}</span>
                    </div>

                    {step.selection_source && (
                      <div className="text-amber-300 mb-1 text-[11px]">
                        <span className="text-slate-400">Selection Source:</span>{" "}
                        {step.selection_source}
                      </div>
                    )}

                    <div className="text-emerald-300 mb-1.5 flex items-start gap-1.5">
                      <span className="text-slate-400 shrink-0">Action:</span>{" "}
                      <span className="font-mono">
                        {step.action.type === "tool_call"
                          ? `${step.action.tool}(${JSON.stringify(step.action.arguments)})`
                          : step.action.type === "ask_user"
                          ? `ask_user("${step.action.question}")`
                          : `final_answer("${step.action.message}")`}
                      </span>
                    </div>

                    {step.observation && (
                      <div className="text-sky-300 mb-1.5 flex items-start gap-1.5">
                        <span className="text-slate-400 shrink-0">Observation:</span>{" "}
                        <pre className="font-mono whitespace-pre-wrap text-[11px] bg-slate-900/60 p-1.5 rounded flex-1">
                          {typeof step.observation === "object"
                            ? JSON.stringify(step.observation, null, 2)
                            : String(step.observation)}
                        </pre>
                      </div>
                    )}

                    {step.completeness_change && (
                      <div className="text-indigo-300 mb-1 flex items-start gap-1.5 text-[11px]">
                        <span className="text-slate-400 shrink-0">Completeness:</span>
                        <span>
                          Unresolved: {step.completeness_change.previous_unresolved?.length ?? "?"} →{" "}
                          <span className="text-emerald-400 font-semibold">
                            {step.completeness_change.current_unresolved?.length ?? "?"} remaining
                          </span>
                        </span>
                      </div>
                    )}

                    {step.error && (
                      <div className="text-rose-400 mt-1 text-[11px]">
                        <span className="text-slate-400">Error:</span> {step.error}
                      </div>
                    )}
                  </div>
                ))
              ) : (
              <div className="text-center py-12 text-slate-500">
                <p>No trace events recorded yet.</p>
              </div>
            )}
            </div>
          )}
        </div>

        {/* Right: Completeness Checklist & Profile Snapshot */}
        <div className="lg:col-span-4 space-y-6">
          {/* Completeness Report Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-slate-900 text-sm">Category Evidence Status</h3>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                  isComplete
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {Math.max(0, 7 - (report?.unresolved_categories?.length || 0))}/7 Resolved
              </span>
            </div>

            <div className="space-y-2.5">
              {(
                [
                  { id: "contact_details", label: "Contact Details" },
                  { id: "job_goal", label: "Job Goal" },
                  { id: "education", label: "Education" },
                  { id: "skills", label: "Skills" },
                  { id: "experience", label: "Experience" },
                  { id: "projects", label: "Projects" },
                  { id: "achievements", label: "Achievements" },
                ] as const
              ).map((cat) => {
                const isResolved = !report?.unresolved_categories?.includes(cat.id);
                return (
                  <div
                    key={cat.id}
                    className={`flex items-center justify-between p-2.5 rounded-lg border text-xs ${
                      isResolved
                        ? "bg-emerald-50/50 border-emerald-200 text-emerald-900"
                        : "bg-slate-50 border-slate-200 text-slate-600"
                    }`}
                  >
                    <span className="font-medium">{cat.label}</span>
                    <span className="flex items-center gap-1 font-semibold">
                      {isResolved ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          Resolved
                        </>
                      ) : (
                        <>
                          <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
                          Unresolved
                        </>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Lock Profile Action */}
            <div className="mt-5 pt-4 border-t border-slate-200">
              {confirmedProfile ? (
                <div className="text-center">
                  <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-2">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-semibold text-emerald-900">
                    Profile Sealed & Certified
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Ready for dense vector retrieval against dataset jobs.
                  </p>
                  <button
                    onClick={onProceedToJobs}
                    className="mt-3 w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                  >
                    Proceed to Job Matching
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : isComplete ? (
                <div>
                  <p className="text-xs text-slate-600 mb-3">
                    All 7 categories are resolved. You can now lock and seal the confirmed profile hash.
                  </p>
                  <button
                    onClick={handleLockProfile}
                    disabled={confirming}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {confirming ? "Sealing Profile..." : "Lock & Confirm Profile"}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500 text-center">
                  Resolve the remaining categories above with the agent to unlock profile confirmation.
                </p>
              )}
            </div>
          </div>

          {/* Hard Constraints Notice */}
          <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 text-xs text-slate-600 space-y-1.5">
            <h4 className="font-semibold text-slate-800 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-blue-600" />
              Evidence Guarantees
            </h4>
            <p>• Only explicit user statements create facts.</p>
            <p>• Empty sections cannot be claimed without explicit user confirmation.</p>
            <p>• Confirmed profiles calculate an immutable SHA-256 factual digest.</p>
          </div>
        </div>
      </div>
    </div>
  );
};
