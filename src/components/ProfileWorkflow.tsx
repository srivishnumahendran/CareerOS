import React, { useState, useEffect, useCallback } from "react";
import { Sparkles, UserPlus, RefreshCw, CheckCircle, ArrowRight, ShieldCheck, AlertCircle } from "lucide-react";
import { StepIndicator, type WorkflowStep } from "./StepIndicator.tsx";
import { IntroductionScreen } from "./IntroductionScreen.tsx";
import { ReviewProfileScreen } from "./ReviewProfileScreen.tsx";
import { ProfileEvidenceAccordion } from "./ProfileEvidenceAccordion.tsx";
import type { ProfileDraft, ProfileCompletenessReport, UserTurn } from "../types/profile.ts";

export const ProfileWorkflow: React.FC = () => {
  const [userId, setUserId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [report, setReport] = useState<ProfileCompletenessReport | null>(null);
  const [turns, setTurns] = useState<UserTurn[]>([]);
  const [initialReviewAccepted, setInitialReviewAccepted] = useState<boolean>(false);

  const [currentStep, setCurrentStep] = useState<WorkflowStep>("introduction");
  const [introductionText, setIntroductionText] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractionError, setExtractionError] = useState<string | null>(null);

  const [isAcceptingReview, setIsAcceptingReview] = useState(false);
  const [acceptSuccessMessage, setAcceptSuccessMessage] = useState<string | null>(null);

  // Initialize a fresh user session
  const startNewUser = useCallback(async () => {
    try {
      setExtractionError(null);
      setAcceptSuccessMessage(null);
      const res = await fetch("/api/profile/start", { method: "POST" });
      if (!res.ok) throw new Error("Failed to initialize user session");
      const data = await res.json();
      setUserId(data.user_id);
      setDraft(data.draft);
      setReport(data.report);
      setTurns(data.turns || []);
      setInitialReviewAccepted(false);
      setIntroductionText("");
      setCurrentStep("introduction");
    } catch (err) {
      setExtractionError((err as Error).message);
    }
  }, []);

  // Fetch current session state
  const refreshSession = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/profile/${userId}`);
      if (!res.ok) throw new Error("Failed to reload user session");
      const data = await res.json();
      setDraft(data.draft);
      setReport(data.report);
      setTurns(data.turns || []);
      setInitialReviewAccepted(data.initial_profile_review_accepted || false);
    } catch (err) {
      console.error("Refresh error:", err);
    }
  }, [userId]);

  // Initial load: create session if none exists
  useEffect(() => {
    startNewUser();
  }, [startNewUser]);

  // Handle Gemini profile extraction
  const handleExtractProfile = async () => {
    if (!introductionText.trim()) return;
    setIsExtracting(true);
    setExtractionError(null);
    setAcceptSuccessMessage(null);

    try {
      const res = await fetch("/api/profile/extract-introduction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          introduction: introductionText.trim(),
          user_id: userId || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gemini extraction failed");
      }

      setUserId(data.user_id);
      setDraft(data.draft);
      setReport(data.report);
      setTurns((prev) => {
        // Avoid duplicate turns in local state
        const exists = prev.some((t) => t.turn_id === data.turn.turn_id);
        return exists ? prev : [...prev, data.turn];
      });

      // Advance to review step
      setCurrentStep("review");
    } catch (err) {
      setExtractionError((err as Error).message);
    } finally {
      setIsExtracting(false);
    }
  };

  // Accept current facts and continue
  const handleAcceptReview = async () => {
    if (!userId) return;
    setIsAcceptingReview(true);
    try {
      const res = await fetch(`/api/profile/${userId}/accept-review`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to accept profile review");
      }

      setDraft(data.draft);
      setReport(data.report);
      setInitialReviewAccepted(true);
      setAcceptSuccessMessage(
        data.report.complete
          ? "All 7 categories are resolved! Your profile is ready for job recommendation."
          : `Review confirmed. ${data.report.unresolved_categories.length} category remaining unresolved for follow-up.`
      );
    } catch (err) {
      setExtractionError((err as Error).message);
    } finally {
      setIsAcceptingReview(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-900">
      {/* Top Application Header */}
      <header
        id="app-header"
        className="bg-white border-b border-slate-200 sticky top-0 z-40"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-xs">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 leading-tight">
                Evidence-Based AI CV Builder
              </h1>
              <p className="text-[11px] text-slate-500 font-medium">
                P04 • Natural-Language Profile Intake & Verification
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              id="start-new-user-button"
              onClick={startNewUser}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5 text-blue-600" />
              <span>Start New User</span>
            </button>
          </div>
        </div>
      </header>

      {/* Step Indicator */}
      <StepIndicator
        currentStep={currentStep}
        onSelectStep={(step) => setCurrentStep(step)}
        canNavigateToReview={Boolean(draft && turns.length > 0)}
      />

      {/* Main Workflow Viewport */}
      <main className="flex-1">
        {/* Acceptance notification toast / banner if present */}
        {acceptSuccessMessage && (
          <div
            id="acceptance-notification-banner"
            className="max-w-5xl mx-auto px-4 sm:px-6 pt-6"
          >
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-3">
                <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                  <span className="font-bold text-xs sm:text-sm block">
                    Initial Profile Review Accepted!
                  </span>
                  <p className="text-xs text-emerald-700 mt-0.5">{acceptSuccessMessage}</p>
                </div>
              </div>
              <button
                onClick={() => setAcceptSuccessMessage(null)}
                className="text-xs font-bold text-emerald-700 hover:underline ml-4"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {/* Step 1: Introduction Screen */}
        {currentStep === "introduction" && (
          <IntroductionScreen
            introductionText={introductionText}
            setIntroductionText={setIntroductionText}
            onExtract={handleExtractProfile}
            isLoading={isExtracting}
            error={extractionError}
            onRetry={handleExtractProfile}
            canProceedToReview={Boolean(draft && turns.length > 0)}
            onProceedToReview={() => setCurrentStep("review")}
          />
        )}

        {/* Step 2: Review Profile Screen */}
        {currentStep === "review" && draft && report && userId && (
          <ReviewProfileScreen
            userId={userId}
            draft={draft}
            report={report}
            onRefresh={refreshSession}
            onAcceptReview={handleAcceptReview}
            isAccepting={isAcceptingReview}
            initialReviewAccepted={initialReviewAccepted}
            onBackToIntro={() => setCurrentStep("introduction")}
          />
        )}

        {/* Debug / Development Provenance Inspector */}
        {userId && draft && report && (
          <ProfileEvidenceAccordion
            userId={userId}
            draft={draft}
            turns={turns}
            report={report}
            initialReviewAccepted={initialReviewAccepted}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-4 px-4 sm:px-6 text-center text-xs text-slate-400 font-mono">
        Evidence-Based AI CV Builder • P04 Profile Extraction • Gemini 3.8 Flash • Deterministic Integrity
      </footer>
    </div>
  );
};
