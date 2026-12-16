import React from "react";
import { Check } from "lucide-react";

export type WorkflowStep = "introduction" | "review" | "agent" | "jobs" | "cv";

interface StepIndicatorProps {
  currentStep: WorkflowStep;
  onSelectStep?: (step: WorkflowStep) => void;
  canNavigateToReview?: boolean;
  canNavigateToAgent?: boolean;
  canNavigateToJobs?: boolean;
  canNavigateToCV?: boolean;
}

export const StepIndicator: React.FC<StepIndicatorProps> = ({
  currentStep,
  onSelectStep,
  canNavigateToReview = false,
  canNavigateToAgent = false,
  canNavigateToJobs = false,
  canNavigateToCV = false,
}) => {
  const steps = [
    {
      id: "introduction" as const,
      num: 1,
      title: "Introduction",
      description: "Natural-language intake",
      status: currentStep === "introduction" ? "active" : "completed",
      clickable: true,
    },
    {
      id: "review" as const,
      num: 2,
      title: "Review Profile",
      description: "Verify initial facts",
      status:
        currentStep === "review"
          ? "active"
          : currentStep !== "introduction"
          ? "completed"
          : canNavigateToReview
          ? "available"
          : "pending",
      clickable: canNavigateToReview,
    },
    {
      id: "agent" as const,
      num: 3,
      title: "Complete Profile",
      description: "Evidence follow-up agent",
      status:
        currentStep === "agent"
          ? "active"
          : currentStep === "jobs" || currentStep === "cv"
          ? "completed"
          : canNavigateToAgent
          ? "available"
          : "pending",
      clickable: canNavigateToAgent,
    },
    {
      id: "jobs" as const,
      num: 4,
      title: "Find Jobs",
      description: "Dense vector match",
      status:
        currentStep === "jobs"
          ? "active"
          : currentStep === "cv"
          ? "completed"
          : canNavigateToJobs
          ? "available"
          : "pending",
      clickable: canNavigateToJobs,
    },
    {
      id: "cv" as const,
      num: 5,
      title: "Tailor CV",
      description: "Grounded CV & PDF",
      status: currentStep === "cv" ? "active" : canNavigateToCV ? "available" : "pending",
      clickable: canNavigateToCV,
    },
  ];

  return (
    <nav
      id="workflow-step-indicator"
      aria-label="Application Workflow Steps"
      className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-3.5"
    >
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 overflow-x-auto py-1">
        {steps.map((step, idx) => {
          const isCompleted = step.status === "completed";
          const isActive = step.status === "active";
          const isUpcoming = step.status === "upcoming";

          return (
            <React.Fragment key={step.id}>
              <button
                id={`step-button-${step.id}`}
                disabled={!step.clickable}
                onClick={() => {
                  if (step.clickable && onSelectStep && (step.id === "introduction" || step.id === "review")) {
                    onSelectStep(step.id);
                  }
                }}
                className={`flex items-center gap-3 text-left whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors ${
                  isActive
                    ? "bg-blue-50 text-blue-900 border border-blue-200"
                    : isCompleted
                    ? "text-slate-700 hover:bg-slate-50 cursor-pointer"
                    : isUpcoming
                    ? "opacity-50 cursor-not-allowed text-slate-400"
                    : "text-slate-500 hover:bg-slate-50 cursor-pointer"
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                    isCompleted
                      ? "bg-emerald-600 text-white"
                      : isActive
                      ? "bg-blue-600 text-white shadow-xs"
                      : "bg-slate-100 text-slate-400 border border-slate-200"
                  }`}
                >
                  {isCompleted ? <Check className="w-4 h-4" /> : step.num}
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-xs sm:text-sm">{step.title}</span>
                    {isUpcoming && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-normal">
                        Upcoming
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-500 block leading-none">
                    {step.description}
                  </span>
                </div>
              </button>

              {idx < steps.length - 1 && (
                <div className="hidden md:block w-8 h-px bg-slate-200 shrink-0" />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </nav>
  );
};
