# Prompt Modules

Static system instructions are kept here and passed separately from user/profile/job data. The extraction prompt defines evidence-only fact extraction. The agent system instruction is in the agent service because it is coupled to the Action schema/tool registry. `cvGenerationPrompt.ts` defines the evidence-constrained CV writer role, task, allowed candidate/job evidence, unsupported-claim rules and structured output expectations.
