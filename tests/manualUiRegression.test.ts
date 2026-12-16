import { getTargetedQuestionForCategory, inferQuestionCategory } from "../src/services/agentService.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  addUserTurn,
  addProjectFact,
  applyExtractedFacts,
  checkProfileCompleteness,
  clearAllSessions,
  createUserSession,
  getProfileDraft,
} from "../src/services/profileService.js";
import {
  mergeSectionOrderWithAvailable,
  semanticMissingEvidenceReasonContradictedByEvidence,
  semanticReasonReferencesContentNotInClaim,
} from "../src/services/cvGenerationService.js";
import {
  enrichExtractionFromFollowUpContext,
  extractProfileFacts,
  fallbackExtractFacts,
} from "../src/services/profileExtractionService.ts";

test("Manual regression: equivalent education wording is deduplicated", () => {
  clearAllSessions();
  const session = createUserSession();
  const turn = addUserTurn(
    session.user_id,
    "introduction",
    "I am currently studying a Bachelor of Computer Science at Example University."
  );

  applyExtractedFacts(session.user_id, turn.turn_id, {
    education: [
      { qualification: "a Bachelor of Computer Science", institution: "Example University", details: "currently studying" },
      { qualification: "Bachelor of Computer Science", institution: "Example University", details: "currently studying" },
    ],
  });

  const draft = getProfileDraft(session.user_id);
  assert.equal(draft.education.items.length, 1);
  assert.equal(draft.education.items[0].institution, "Example University");
});

test("Manual regression: AI section order cannot hide a populated skills section", () => {
  const baseline = ["summary", "skills", "projects", "education"] as const;
  const merged = mergeSectionOrderWithAvailable(
    ["summary", "projects", "education"],
    [...baseline]
  );

  assert.deepEqual(merged, ["summary", "projects", "education", "skills"]);
  assert.ok(merged.includes("skills"));
});

test("Manual regression: professional summary is narrative and sections remain distinct", () => {
  const source = readFileSync(
    new URL("../src/services/cvGenerationService.ts", import.meta.url),
    "utf8"
  );

  assert.equal(source.includes("Career goal: ${targetRole}"), false);
  assert.equal(source.includes("Education: ${e.qualification}"), false);
  assert.equal(source.includes("Confirmed skills include"), false);
  assert.equal(source.includes("Selected projects include"), false);
  assert.ok(source.includes("Technical skills include"));
  assert.ok(source.includes("Completed ${detail} as ${roleOrg}"));
  assert.ok(source.includes("Seeking ${targetRole}"));
});


test("Manual regression: semantic summary sentences use sentence-specific evidence domains", () => {
  const source = readFileSync(
    new URL("../src/services/cvGenerationService.ts", import.meta.url),
    "utf8"
  );
  assert.ok(source.includes("const summaryIdsForSentence = (sentence: string): string[]"));
  assert.ok(source.includes("source_fact_ids: sentenceFactIds"));
  assert.ok(source.includes("evidence: sentenceFactIds.map"));
});

test("Manual regression: sentence-like and clean titles for the same project are deduplicated", () => {
  clearAllSessions();
  const session = createUserSession();
  const turn = addUserTurn(
    session.user_id,
    "introduction",
    "I built an open-source task management tool using React and Node as my final year project."
  );

  applyExtractedFacts(session.user_id, turn.turn_id, {
    projects: [
      {
        title: "An open-source task management tool using React and Node as my final year project",
        description: "Built an open-source task management tool using React and Node as my final year project.",
      },
      {
        title: "open-source task management tool",
        context: "final year project",
        technologies: ["React", "Node"],
      },
    ],
  });

  const draft = getProfileDraft(session.user_id);
  assert.equal(draft.projects.items.length, 1);
  assert.equal(draft.projects.items[0].title.toLowerCase(), "open-source task management tool");
  assert.deepEqual(draft.projects.items[0].technologies, ["React", "Node"]);
});

test("Manual regression: semantic checker cannot claim exact cited skills are absent from its own evidence", () => {
  const reason =
    "The claim includes TypeScript, React, and PostgreSQL, which are not present in the allowed evidence for this claim.";
  const evidence = ["Python", "TypeScript", "React", "PostgreSQL", "Junior Software Engineer | CloudCorp"];

  assert.equal(semanticMissingEvidenceReasonContradictedByEvidence(reason, evidence), true);
  assert.equal(
    semanticMissingEvidenceReasonContradictedByEvidence(
      "The evidence states the education is third year student, which does not support degree completion.",
      evidence
    ),
    false
  );
});


test("Manual regression: model project title polluted by preceding experience text collapses to one clean project", () => {
  clearAllSessions();
  const session = createUserSession();
  const turn = addUserTurn(
    session.user_id,
    "introduction",
    "I worked as a Junior Software Engineer at CloudCorp and built microservices with Node.js. I developed an open-source task management tool using React and Node as my final year project."
  );

  applyExtractedFacts(session.user_id, turn.turn_id, {
    projects: [
      {
        title: "Microservices with Node.js. I developed an open-source task management tool",
        description: "Built microservices with Node.js. I developed an open-source task management tool using React and Node.",
        technologies: ["React", "Node"],
      },
      {
        title: "open-source task management tool",
        context: "final year project",
        technologies: ["React", "Node"],
      },
    ],
  });

  const draft = getProfileDraft(session.user_id);
  assert.equal(draft.projects.items.length, 1);
  assert.equal(draft.projects.items[0].title.toLowerCase(), "open-source task management tool");
  assert.equal((draft.projects.items[0].description || "").toLowerCase().includes("microservices with node.js"), false);
});

test("Manual regression: semantic batch mix-up cannot attach Node.js project/experience text to a summary that does not contain it", () => {
  const summary =
    "Currently studying a Bachelor of Science in Computer Science at Pacific Tech University with technical skills in Python, TypeScript, React, PostgreSQL and experience as Junior Software Engineer at CloudCorp. Seeking graduate software engineer.";
  const mismatchedReason =
    "The claim includes Node.js and microservices experience under CloudCorp which is not present in the allowed evidence for CloudCorp, and mixes evidence across unrelated items.";

  assert.equal(semanticReasonReferencesContentNotInClaim(mismatchedReason, summary), true);
  assert.equal(
    semanticReasonReferencesContentNotInClaim(
      "The evidence states the education is third year student, which does not support a graduated status implied by the claim.",
      summary
    ),
    false
  );
});


test("Manual regression: a project title alone resolves the projects category", () => {
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "I built a portfolio website.");
  addProjectFact(session.user_id, [turn.turn_id], { title: "Portfolio website" });

  const report = checkProfileCompleteness(session.user_id);
  assert.equal(report.categories.projects.resolved, true);
  assert.equal(report.unresolved_categories.includes("projects"), false);
});

test("Manual regression: project enrichment is optional and cannot cause a repeated project follow-up loop", async () => {
  const session = createUserSession();
  const intro = addUserTurn(session.user_id, "introduction", "I built a portfolio website.");
  addProjectFact(session.user_id, [intro.turn_id], { title: "Portfolio website" });

  // The profile can still be incomplete for other categories, but projects must no longer be unresolved.
  const before = checkProfileCompleteness(session.user_id);
  assert.equal(before.unresolved_categories.includes("projects"), false);
  assert.notEqual(getTargetedQuestionForCategory("projects"), "Could you please provide a brief description, the technologies used, or the context for your project?");
});

test("Manual regression: generic 'I have none' resolves the category the agent just asked about", () => {
  const extraction = enrichExtractionFromFollowUpContext(
    "I have none",
    "education",
    { confirmed_absence: [] }
  );
  assert.deepEqual(extraction.confirmed_absence, ["education"]);
  assert.equal(extraction.education, undefined);
  assert.equal(extraction.experience, undefined);
});

test("Manual regression: an off-target 'No experience' answer does not incorrectly clear Education", () => {
  const extraction = enrichExtractionFromFollowUpContext(
    "No experience",
    "education",
    { confirmed_absence: ["experience"] }
  );
  assert.deepEqual(extraction.confirmed_absence, ["experience"]);
  assert.equal(extraction.education, undefined);
});

test("Manual regression: concise contextual answers are preserved without relying on introduction phrasing", () => {
  const skills = enrichExtractionFromFollowUpContext(
    "Python, SQL",
    "skills",
    { confirmed_absence: [] }
  );
  assert.deepEqual(skills.skills?.map((item) => item.name), ["Python", "SQL"]);

  const goal = enrichExtractionFromFollowUpContext(
    "Data Analyst",
    "job_goal",
    { confirmed_absence: [] }
  );
  assert.equal(goal.job_goal?.primary_goal, "Data Analyst");
});

test("Manual regression: model questions for resolved categories are identifiable instead of being treated as the first unresolved category", () => {
  assert.equal(
    inferQuestionCategory("Please share your education or degree details.", ["achievements"]),
    "education"
  );
  assert.equal(
    inferQuestionCategory("Please share an achievement or award.", ["achievements"]),
    "achievements"
  );
});

test("Manual regression: profile-review editor uses the actual profile schema fields", () => {
  const source = readFileSync(
    new URL("../src/components/ReviewProfileScreen.tsx", import.meta.url),
    "utf8"
  );

  assert.equal(source.includes("target_roles"), false);
  assert.equal(source.includes("location_preference"), false);
  assert.equal(source.includes("field_of_study"), false);
  assert.equal(source.includes("eduForm.grade"), false);
  assert.equal(source.includes("achForm.description"), false);
  assert.ok(source.includes("supporting_preferences"));
  assert.ok(source.includes("eduForm.details"));
  assert.ok(source.includes("achForm.context"));
});

test("Manual regression: agent state remembers which unresolved category a follow-up question targets", async () => {
  clearAllSessions();
  const session = createUserSession();
  const { resetAgentState, runAgentLoop } = await import("../src/services/agentService.ts");
  resetAgentState(session.user_id);

  const state = await runAgentLoop(session.user_id, {
    maxStepsThisTurn: 1,
    mockAction: {
      type: "ask_user",
      question: "Please share the education you want included, or explicitly tell me if you have none to add.",
    },
  });

  assert.equal(state.status, "waiting_for_user");
  assert.equal(state.last_asked_category, "education");
});

test("Manual regression: complete synthetic Sarah introduction is fully recovered even when model omits fields", async () => {
  clearAllSessions();
  const { processIntroductionExtraction } = await import("../src/services/profileExtractionService.ts");
  const intro =
    "My name is Sarah Chen and my email is sarah.chen@example.edu. " +
    "I am graduating with a Bachelor of Science in Computer Science from Pacific Tech University. " +
    "My skills include Python, TypeScript, React, and PostgreSQL. " +
    "I completed a 3-month summer internship as a Junior Software Engineer at CloudCorp, where I built microservices with Node.js. " +
    "I developed an open-source task management tool using React and Node as my final year project. " +
    "I was awarded First Place in the 2024 Tech Hackathon. " +
    "I am looking for a graduate software engineer position focusing on web platforms.";

  const result = await processIntroductionExtraction(intro, undefined, {
    client: { models: { generateContent: async () => ({ text: "{}" }) } },
  });

  assert.equal(result.report.complete, true);
  assert.equal(result.draft.education.items.length, 1);
  assert.equal(result.draft.education.items[0].institution, "Pacific Tech University");
  assert.deepEqual(
    result.draft.skills.items.map((item) => item.name),
    ["Python", "TypeScript", "React", "PostgreSQL"]
  );
  assert.equal(result.draft.experience.items.length, 1);
  assert.equal(result.draft.experience.items[0].role, "Junior Software Engineer");
  assert.equal(result.draft.experience.items[0].organisation, "CloudCorp");
  assert.equal(result.draft.projects.items.length, 1);
  assert.equal(result.draft.achievements.items.length, 1);
  assert.match(result.draft.achievements.items[0].title, /First Place/i);
  assert.equal(result.draft.job_goal.data?.primary_goal, "graduate software engineer");
});

test("Manual regression: concurrent initial agent runs cannot duplicate the same ask_user question", async () => {
  clearAllSessions();
  const session = createUserSession();
  const { resetAgentState, runAgentLoop } = await import("../src/services/agentService.ts");
  resetAgentState(session.user_id);
  const action = {
    type: "ask_user" as const,
    question: "Please share the education you want included, or explicitly tell me if you have none to add.",
  };

  const [a, b] = await Promise.all([
    runAgentLoop(session.user_id, { maxStepsThisTurn: 1, mockAction: action }),
    runAgentLoop(session.user_id, { maxStepsThisTurn: 1, mockAction: action }),
  ]);
  const finalState = a.trace.length >= b.trace.length ? a : b;
  const asks = finalState.trace.filter((event) => event.action.type === "ask_user");
  assert.equal(asks.length, 1);
  assert.equal(finalState.status, "waiting_for_user");
});

test("Manual regression: CV screen cannot spin forever and PDF export is available after generation without evidence gating", () => {
  const source = readFileSync(
    new URL("../src/components/CVTailorScreen.tsx", import.meta.url),
    "utf8"
  );
  assert.equal(source.includes("if (loading || !cv)"), false);
  assert.ok(source.includes("CV generation could not be completed."));
  assert.ok(source.includes("setCv(doc);"));
  assert.ok(source.includes("onClick={downloadPdf}"));
  assert.equal(source.includes("Validate Edits"), false);
  assert.equal(source.includes("PDF export is blocked"), false);
  assert.equal(source.includes("audit?.valid"), false);
  assert.ok(source.includes("Request timed out after"));
});

test("Manual regression: professional summary keeps skills and internship evidence in separate sentences", () => {
  const source = readFileSync(
    new URL("../src/services/cvGenerationService.ts", import.meta.url),
    "utf8"
  );
  assert.ok(source.includes("Technical skills include ${topSkills.map((s) => s.name).join(\", \")}."));
  assert.ok(source.includes("Completed ${detail} as ${roleOrg}."));
  assert.ok(source.includes("Validate summary sentence-by-sentence"));
  assert.equal(source.includes("with ${skillPhrase}"), false);
  assert.equal(source.includes("experience as ${label}"), false);
});


test("Manual regression: canonical job-goal summary sentence bypasses only the false semantic wrapper check", () => {
  const source = readFileSync(
    new URL("../src/services/cvGenerationService.ts", import.meta.url),
    "utf8"
  );
  assert.ok(source.includes("export function isCanonicalJobGoalSummarySentence"));
  assert.ok(source.includes("if (isCanonicalJobGoalSummarySentence(sentence, profile)) continue;"));
  assert.ok(source.includes("normalizeSummarySentence(`Seeking ${goal}.`)"));
});


test("Manual regression: complete Alex introduction resolves projects from completed project and REST API wording", () => {
  clearAllSessions();
  const session = createUserSession();
  const raw = "My name is Alex Morgan and my email is alex.morgan@example.com. I am currently studying a Bachelor of Computer Science at Example University. My skills are Python, SQL, Git and PyTorch. I completed an image classification project using Python and PyTorch where I trained and compared image classification models. I also built a small REST API using Python. I have no professional work experience and no achievements to add. I am looking for a graduate machine learning engineer role.";
  const turn = addUserTurn(session.user_id, "introduction", raw);
  const extraction = fallbackExtractFacts(raw);
  applyExtractedFacts(session.user_id, turn.turn_id, extraction);

  const draft = getProfileDraft(session.user_id);
  assert.equal(draft.projects.status, "provided");
  assert.ok(draft.projects.items.some((project) => project.title.toLowerCase().includes("image classification project")));
  assert.ok(draft.projects.items.some((project) => project.title.toLowerCase().includes("rest api")));

  const report = checkProfileCompleteness(session.user_id);
  assert.equal(report.categories.projects.resolved, true);
  assert.equal(report.complete, true);
});

test("Manual regression: final Liam sample introduction resolves projects and workshop activity", () => {
  const text = "My name is Liam Patel and my email is liam.patel@example.com. I am a third-year Bachelor of Computing Science student at the University of Technology Sydney. My skills are Python, pandas, NumPy, scikit-learn, PyTorch basics, SQL, Hugging Face Transformers basics, Git and Jupyter Notebook. I built a Coursework Retrieval Assistant for 43007 using Python, embeddings, FAISS, prompt design, an LLM API and Git. I also completed a Text Classification Study using Python, pandas, NumPy, scikit-learn, PyTorch basics and Hugging Face Transformers basics, where I compared precision and recall across model settings. I have no professional work experience. An activity I want to include is volunteering as a helper at a fictional UTS AI and Data Science Society workshop; this activity is synthetic and not a verified UTS record. I am looking for an AI Intern role.";
  const extraction = fallbackExtractFacts(text);
  assert.equal(extraction.projects?.length, 2);
  assert.ok(extraction.projects?.some((p) => /coursework retrieval assistant/i.test(p.title)));
  assert.ok(extraction.projects?.some((p) => /text classification study/i.test(p.title)));
  assert.equal(extraction.achievements?.length, 1);
  assert.match(extraction.achievements?.[0]?.title || "", /volunteering as a helper/i);
  assert.deepEqual(extraction.confirmed_absence, ["experience"]);
});

test("Manual regression: final Ethan sample introduction resolves part-time experience, both projects and activity", () => {
  const text = "My name is Ethan Nguyen and my email is ethan.nguyen@example.com. I am a third-year Bachelor of Computing Science student in the Industry Degree Academy pathway at the University of Technology Sydney. My skills are Java, Python, SQL, REST APIs, Git, Docker basics, CI basics, unit testing and Jira-style task tracking. I work part-time as a Software Development Cadet at a fictional technology company, where I fix small backend issues, add automated tests, update API documentation, use a basic CI test pipeline and join sprint planning. I completed a Team Service Platform project using Java, REST APIs, PostgreSQL, JUnit and Git, where I implemented backend endpoints and wrote unit tests. I also built a Tool-Call Agent Prototype for 43007 using Python, structured tool calls, prompt design and JSON. An activity I want to include is helping organise a fictional student software showcase; this activity is synthetic and not a verified UTS record. I am looking for a Graduate Software Engineer role.";
  const extraction = fallbackExtractFacts(text);
  assert.equal(extraction.experience?.length, 1);
  assert.match(extraction.experience?.[0]?.role || "", /software development cadet/i);
  assert.equal(extraction.projects?.length, 2);
  assert.ok(extraction.projects?.some((p) => /team service platform/i.test(p.title)));
  assert.ok(extraction.projects?.some((p) => /tool-call agent prototype/i.test(p.title)));
  assert.equal(extraction.achievements?.length, 1);
  assert.match(extraction.achievements?.[0]?.title || "", /helping organise/i);
});

test("Manual regression: 'no other/more X' follow-up answers are treated as absence, never stored as a fact", () => {
  const cases: Array<[string, "achievements" | "projects" | "experience" | "education"]> = [
    ["I have no other achievements to add.", "achievements"],
    ["No more projects.", "projects"],
    ["I have no other experience.", "experience"],
    ["I have no further education.", "education"],
  ];
  for (const [answer, category] of cases) {
    const extraction = enrichExtractionFromFollowUpContext(answer, category, fallbackExtractFacts(answer));
    assert.deepEqual(extraction.confirmed_absence, [category], answer);
    assert.equal((extraction[category] as unknown[] | undefined)?.length ?? 0, 0, `${answer} must not create a ${category} fact`);
  }
});

test("Live-run regression: a bare reply to the contact question is not stored as the candidate's name", () => {
  for (const reply of ["That is everything.", "Sure", "I'd rather not say", "no", "OK thanks"]) {
    const extraction = enrichExtractionFromFollowUpContext(reply, "contact_details", { confirmed_absence: [] });
    assert.equal(extraction.contact_details?.name, undefined, reply);
  }
  assert.equal(enrichExtractionFromFollowUpContext("Priya Raman", "contact_details", { confirmed_absence: [] }).contact_details?.name, "Priya Raman");
  assert.equal(enrichExtractionFromFollowUpContext("My name is priya raman.", "contact_details", { confirmed_absence: [] }).contact_details?.name, "priya raman");
});

test("Live-run regression: project parsing stops at sentence and clause boundaries but keeps dotted technologies", () => {
  const intro = "Last summer I interned at LedgerLeaf, where I built REST endpoints in Python. With three classmates I built a course planner API using FastAPI and PostgreSQL; I designed the prerequisite checker and wrote its tests.";
  const projects = fallbackExtractFacts(intro).projects || [];
  assert.deepEqual(projects.map((p) => p.title), ["Course planner API"]);
  assert.deepEqual(projects[0].technologies, ["FastAPI", "PostgreSQL"]);
  const node = fallbackExtractFacts("I built a chat app using Node.js and React.").projects || [];
  assert.deepEqual(node[0].technologies, ["Node.js", "React"]);
});

test("Live-run regression: a model 'phone' that is really an email address is dropped", async () => {
  const client = { models: { generateContent: async () => ({ text: JSON.stringify({ contact_details: { name: "Priya Raman", email: "priya@example.com", phone: "priya@example.com" } }) }) } };
  const extraction = await extractProfileFacts("Hi, I'm Priya Raman (priya@example.com).", { client });
  assert.equal(extraction.contact_details?.email, "priya@example.com");
  assert.equal(extraction.contact_details?.phone, undefined);
  const ok = { models: { generateContent: async () => ({ text: JSON.stringify({ contact_details: { name: "A B", email: "a@example.com", phone: "+61 400 111 222" } }) }) } };
  assert.equal((await extractProfileFacts("My phone is +61 400 111 222.", { client: ok })).contact_details?.phone, "+61 400 111 222");
});
