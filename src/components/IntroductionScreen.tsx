import React from "react";
import { Sparkles, AlertCircle, RefreshCw, FileText, ArrowRight, Clock } from "lucide-react";
import { describeRetryTime, type ProfileLimit } from "../lib/profileLimit.ts";

interface IntroductionScreenProps {
  introductionText: string;
  setIntroductionText: (text: string) => void;
  onExtract: () => void;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  canProceedToReview?: boolean;
  onProceedToReview?: () => void;
  /** Set while this network's new-profile allowance is used up and no profile exists yet. */
  profileLimit?: ProfileLimit | null;
  now?: number;
}

export const IntroductionScreen: React.FC<IntroductionScreenProps> = ({
  introductionText,
  setIntroductionText,
  onExtract,
  isLoading,
  error,
  onRetry,
  canProceedToReview = false,
  onProceedToReview,
  profileLimit = null,
  now = Date.now(),
}) => {
  const blocked = Boolean(profileLimit);
  const exampleSyntheticIntroductions = [
    {
      label: "Synthetic Student (Complete)",
      text:
        "My name is Sarah Chen and my email is sarah.chen@example.edu. " +
        "I am graduating with a Bachelor of Science in Computer Science from Pacific Tech University. " +
        "My skills include Python, TypeScript, React, and PostgreSQL. " +
        "I completed a 3-month summer internship as a Junior Software Engineer at CloudCorp, where I built microservices with Node.js. " +
        "I developed an open-source task management tool using React and Node as my final year project. " +
        "I was awarded First Place in the 2024 Tech Hackathon. " +
        "I am looking for a graduate software engineer position focusing on web platforms.",
    },
    {
      label: "Synthetic Student (No Experience, Explicit Absence)",
      text:
        "My name is David Miller and my email is david.m@example.com. " +
        "I study BSc Computing at City University. I know Java and Python. " +
        "I have no work experience. " +
        "I built a student grade tracker desktop app using Java. " +
        "I want to find an entry-level junior developer role.",
    },
    {
      label: "Partial Contact Student",
      text:
        "Hi, I am Alex Rivera. I know Python, Go, and Docker. " +
        "I created an automated CI/CD pipeline project on GitHub. " +
        "I don't have any formal work experience yet.",
    },
  ];

  return (
    <div id="introduction-screen" className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <span className="text-xs font-bold text-blue-600 uppercase tracking-wider mb-1 block">
              Step 1 • Profile Fact Intake
            </span>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Tell us about your background
            </h2>
          </div>
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 bg-blue-50 text-blue-700 text-xs font-semibold rounded-full border border-blue-200">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Evidence-Safe AI Extraction</span>
          </div>
        </div>

        <p className="text-slate-600 text-sm leading-relaxed mb-5">
          Tell us about yourself in your own words. You can include your name, email,
          education, skills, experience, projects, achievements and the type of role you
          are looking for. Missing information can be completed later.
        </p>

        {/* New-profile allowance notice: not an extraction failure, and retrying won't help yet */}
        {profileLimit && (
          <div
            id="profile-limit-notice"
            role="status"
            className="mb-6 p-4 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 flex items-start gap-3 text-sm"
          >
            <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold mb-1">New-profile limit reached for this network</p>
              <p className="text-amber-800 text-xs leading-relaxed">
                To prevent abuse, the demo limits how many new profiles one network can start per hour. Nothing went wrong
                with your introduction, which is kept below. You can extract it at{" "}
                <strong>{describeRetryTime(profileLimit.until, now)}</strong>; the button turns back on automatically.
              </p>
            </div>
          </div>
        )}

        {/* Error Notification with Retry */}
        {error && !profileLimit && (
          <div
            id="extraction-error-banner"
            className="mb-6 p-4 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-3 text-sm"
          >
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold mb-1">Extraction Request Failed</p>
              <p className="text-rose-700 text-xs leading-relaxed mb-3">{error}</p>
              <button
                id="retry-extraction-button"
                onClick={onRetry}
                disabled={isLoading}
                className="inline-flex items-center gap-2 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium rounded-md transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
                <span>Retry Extraction</span>
              </button>
            </div>
          </div>
        )}

        {/* Natural Language Textarea */}
        <div className="mb-4">
          <label
            htmlFor="user-introduction-textarea"
            className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2"
          >
            Your Introduction
          </label>
          <textarea
            id="user-introduction-textarea"
            rows={8}
            disabled={isLoading}
            value={introductionText}
            onChange={(e) => setIntroductionText(e.target.value)}
            placeholder="Type your background, education, technical skills, projects, work experience, achievements, and career goal here..."
            className="w-full rounded-lg border border-slate-300 p-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-sans leading-relaxed disabled:bg-slate-50 disabled:text-slate-500 transition"
          />
          <div className="flex justify-between items-center text-xs text-slate-400 mt-2">
            <span>Only explicitly stated facts will be extracted. Nothing will be inferred.</span>
            <span>{introductionText.trim().length} characters</span>
          </div>
        </div>

        {/* Quick Sample Presets */}
        <div className="mb-6 pt-2">
          <span className="text-xs font-semibold text-slate-500 mb-2 block">
            Or load a synthetic sample to test:
          </span>
          <div className="flex flex-wrap gap-2">
            {exampleSyntheticIntroductions.map((sample, idx) => (
              <button
                key={idx}
                id={`sample-button-${idx}`}
                disabled={isLoading}
                onClick={() => setIntroductionText(sample.text)}
                className="text-xs px-3 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors cursor-pointer disabled:opacity-50"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-100">
          <div className="text-xs text-slate-500">
            Your introduction is kept in this temporary session and sent to Google's Gemini API to extract facts. Google's terms for the API tier govern its retention and use, so please use synthetic or non-sensitive details.
          </div>

          <div className="flex items-center gap-3">
            {canProceedToReview && onProceedToReview && (
              <button
                id="view-current-profile-button"
                onClick={onProceedToReview}
                className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg transition-colors inline-flex items-center gap-2"
              >
                <FileText className="w-4 h-4" />
                <span>View Extracted Profile</span>
              </button>
            )}

            <button
              id="extract-profile-button"
              disabled={isLoading || blocked || introductionText.trim().length === 0}
              title={blocked ? "Available again when the new-profile limit resets (see the notice above)." : undefined}
              onClick={onExtract}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isLoading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Extracting Evidence...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Extract Profile Facts</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
