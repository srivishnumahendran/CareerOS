import React, { useState, useEffect, useCallback, useRef } from "react";
import { Sparkles, UserPlus, RefreshCw, CheckCircle, ArrowRight, ShieldCheck, AlertCircle } from "lucide-react";
import { StepIndicator, type WorkflowStep } from "./StepIndicator.tsx";
import { IntroductionScreen } from "./IntroductionScreen.tsx";
import { ReviewProfileScreen } from "./ReviewProfileScreen.tsx";
import { AgentChatScreen } from "./AgentChatScreen.tsx";
import { JobMatchingScreen } from "./JobMatchingScreen.tsx";
import { CVTailorScreen } from "./CVTailorScreen.tsx";
import { ProfileEvidenceAccordion } from "./ProfileEvidenceAccordion.tsx";
import { CareerToolsScreen } from "./career/CareerToolsScreen.tsx";
import { VisualProfileScreen } from "./VisualProfileScreen.tsx";
import { Image as ImageIcon } from "lucide-react";
import type { ProfileDraft, ProfileCompletenessReport, UserTurn, ConfirmedProfile } from "../types/profile.ts";
import type { GeneratedCVDocument } from "../types/cv.ts";
import { profileLimitFrom, type ProfileLimit } from "../lib/profileLimit.ts";

export const ProfileWorkflow: React.FC = () => {
  const [userId, setUserId] = useState<string | null>(null);
  const [careerOpen, setCareerOpen] = useState(false);
  const [showVisualProfile, setShowVisualProfile] = useState(false);
  const [careerTab, setCareerTab] = useState<"evidence" | "interview" | "review">("evidence");
  const [cvForReview, setCvForReview] = useState<GeneratedCVDocument | null>(null);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [report, setReport] = useState<ProfileCompletenessReport | null>(null);
  const [turns, setTurns] = useState<UserTurn[]>([]);
  const [initialReviewAccepted, setInitialReviewAccepted] = useState<boolean>(false);
  const [confirmedProfile, setConfirmedProfile] = useState<ConfirmedProfile | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const [currentStep, setCurrentStep] = useState<WorkflowStep>("introduction");
  const [introductionText, setIntroductionText] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractionError, setExtractionError] = useState<string | null>(null);

  const [isAcceptingReview, setIsAcceptingReview] = useState(false);
  const [acceptSuccessMessage, setAcceptSuccessMessage] = useState<string | null>(null);
  const [sessionEnded, setSessionEnded] = useState(false);
  // New-profile allowance for this network (HTTP 429 PROFILE_LIMIT). While set, creating a
  // profile is disabled until `until`; the typed introduction is kept.
  const [profileLimit, setProfileLimit] = useState<ProfileLimit | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const startInFlight = useRef(false);
  const extractInFlight = useRef(false);

  useEffect(() => {
    if (!profileLimit) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= profileLimit.until) setProfileLimit(null);
    }, 15_000);
    return () => clearInterval(timer);
  }, [profileLimit]);
  const limitActive = Boolean(profileLimit && now < profileLimit.until);

  useEffect(() => {
    const onExpired = () => setSessionEnded(true);
    window.addEventListener("careeros:session-expired", onExpired);
    return () => window.removeEventListener("careeros:session-expired", onExpired);
  }, []);

  // Initialize a fresh user session
  // The server reuses this browser's blank profile, so reloads and repeat clicks do not
  // consume the network's new-profile allowance; the ref also drops overlapping clicks.
  const startNewUser = useCallback(async () => {
    if (startInFlight.current) return;
    startInFlight.current = true;
    try {
      setExtractionError(null);
      setAcceptSuccessMessage(null);
      setConfirmedProfile(null);
      setSelectedJobId(null);
      setCareerOpen(false);
      setShowVisualProfile(false);
      setCvForReview(null);
      setSessionEnded(false);
      const res = await fetch("/api/profile/start", { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const limit = profileLimitFrom(res.status, body, res.headers.get("Retry-After"));
        if (limit) {
          setNow(Date.now());
          setProfileLimit(limit);
          return;
        }
        throw new Error(body.error || "Failed to initialize user session");
      }
      const data = await res.json();
      setProfileLimit(null);
      setUserId(data.user_id);
      setDraft(data.draft);
      setReport(data.report);
      setTurns(data.turns || []);
      setInitialReviewAccepted(false);
      setIntroductionText("");
      setCurrentStep("introduction");
    } catch (err) {
      setExtractionError((err as Error).message);
    } finally {
      startInFlight.current = false;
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

      // Check if confirmed profile exists
      const confRes = await fetch(`/api/profile/${userId}/confirmed`);
      if (confRes.ok) {
        const confData = await confRes.json();
        if (confData.confirmed_profile) {
          setConfirmedProfile(confData.confirmed_profile);
        }
      }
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
    if (!introductionText.trim() || extractInFlight.current) return;
    // Without a profile, extraction must create one: don't send a request bound to be refused.
    if (!userId && limitActive) return;
    extractInFlight.current = true;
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

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const limit = profileLimitFrom(res.status, data, res.headers.get("Retry-After"));
        if (limit) {
          setNow(Date.now());
          setProfileLimit(limit);
          return;
        }
        throw new Error(data.error || "Gemini extraction failed");
      }

      setProfileLimit(null);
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
      extractInFlight.current = false;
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
          : `Review confirmed. Advancing to Evidence Follow-up Agent to complete remaining categories.`
      );
      // Automatically advance to agent step
      setCurrentStep("agent");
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
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 min-h-16 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-xs">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 leading-tight">
                CareerOS CV Builder
              </h1>
              <p className="hidden sm:block text-[11px] text-slate-500 font-medium">
                Confirmed profiles • Job matching • Multimodal career tools
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {userId && <button onClick={() => { setCareerTab("evidence"); setCareerOpen(true); }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 border border-blue-200 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100">
              <ImageIcon size={15}/> Career Tools
            </button>}
            {confirmedProfile && <button onClick={() => { setCareerOpen(false); setShowVisualProfile(true); }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-50 border border-violet-200 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100">
              Visual Profile
            </button>}
            <button
              id="start-new-user-button"
              onClick={startNewUser}
              disabled={limitActive}
              title={limitActive ? "The new-profile limit for this network has been reached; see the notice below." : undefined}
              className="disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5 text-blue-600" />
              <span>Start New Candidate</span>
            </button>
          </div>
        </div>
      </header>

      <div className="bg-slate-50 border-b border-slate-200 px-4 sm:px-6 py-2 text-[11px] leading-snug text-slate-600" role="note">
        <strong>Temporary demo.</strong> Your profile is kept only in this server's memory. It is deleted after 2 hours of inactivity or whenever the server restarts, and it cannot be recovered. There are no accounts or saved profiles, so download anything you want to keep.
        {" "}Text and files you submit for AI features are sent to Google's Gemini API for processing. Google's terms decide how long it keeps them and, on some API tiers, allow it to use them to improve its products. Use synthetic or non-sensitive details.
      </div>
      {sessionEnded && (
        <div role="alert" className="bg-amber-50 border-b border-amber-300 px-4 sm:px-6 py-3 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <span><strong>Your temporary session has ended.</strong> It expired after inactivity or the demo server restarted, so this profile is no longer available. Nothing was saved.</span>
          <button onClick={startNewUser} className="self-start sm:self-auto rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white">Start a new profile</button>
        </div>
      )}

      {/* Step Indicator */}
      {!careerOpen && !showVisualProfile && <StepIndicator
        currentStep={currentStep}
        onSelectStep={(step) => setCurrentStep(step)}
        canNavigateToReview={Boolean(draft && turns.length > 0)}
        canNavigateToAgent={Boolean(draft && (initialReviewAccepted || turns.length > 0))}
        canNavigateToJobs={Boolean(confirmedProfile !== null)}
        canNavigateToCV={Boolean(confirmedProfile !== null && selectedJobId !== null)}
      />}

      {/* Main Workflow Viewport */}
      <main className="flex-1">
        {careerOpen && userId && <CareerToolsScreen userId={userId} confirmedProfile={confirmedProfile}
          selectedJobId={selectedJobId} initialTab={careerTab} cvForReview={cvForReview} onDraftUpdated={refreshSession}
          onBack={() => setCareerOpen(false)} />}
        {showVisualProfile && confirmedProfile && <VisualProfileScreen confirmedProfile={confirmedProfile} onBack={() => setShowVisualProfile(false)} />}
        {/* Kept mounted (only hidden) while Career Tools or Visual Profile is open, so CV edits
            and other in-progress work survive navigating to those screens and back. */}
        <div hidden={careerOpen || showVisualProfile}>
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
                    Profile Review Accepted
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
            profileLimit={!userId && limitActive ? profileLimit : null}
            now={now}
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

        {/* Step 3: Autonomous Evidence Agent Screen */}
        {currentStep === "agent" && draft && report && userId && (
          <AgentChatScreen
            userId={userId}
            draft={draft}
            report={report}
            turns={turns}
            onStateUpdated={refreshSession}
            onProfileConfirmed={(confirmed) => {
              setConfirmedProfile(confirmed);
              refreshSession();
            }}
            onProceedToJobs={() => setCurrentStep("jobs")}
          />
        )}

        {/* Step 4: Dense Vector Job Matching Screen */}
        {currentStep === "jobs" && userId && confirmedProfile && (
          <JobMatchingScreen
            userId={userId}
            confirmedProfile={confirmedProfile}
            onSelectJobForCV={(jobId) => {
              setSelectedJobId(jobId);
              setCurrentStep("cv");
            }}
            onBackToAgent={() => setCurrentStep("agent")}
          />
        )}

        {/* Step 5: Grounded CV Tailor & PDF Export Screen */}
        {currentStep === "cv" && userId && confirmedProfile && selectedJobId && (
          <CVTailorScreen
            userId={userId}
            confirmedProfile={confirmedProfile}
            initialJobId={selectedJobId}
            onBackToJobs={() => setCurrentStep("jobs")}
            onOpenCVReview={(currentCV) => { setCvForReview(currentCV); setCareerTab("review"); setCareerOpen(true); }}
          />
        )}

        {/* Provenance Inspector on Steps 1 & 2 */}
        {(currentStep === "introduction" || currentStep === "review") &&
          userId &&
          draft &&
          report && (
            <ProfileEvidenceAccordion
              userId={userId}
              draft={draft}
              turns={turns}
              report={report}
              initialReviewAccepted={initialReviewAccepted}
            />
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-4 px-4 sm:px-6 text-center text-xs text-slate-400 font-mono">
        CareerOS | Multimodal CV Builder
      </footer>
    </div>
  );
};
