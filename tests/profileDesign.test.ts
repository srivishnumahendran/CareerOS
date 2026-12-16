import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDesignPrompt, checkTagline, designProfile, fallbackDesign, profileToDesignInput, sanitiseDesign, availableSections,
  type DesignInput,
} from "../src/services/profileDesignService.ts";
import { buildVisualProfilePdf, orderSkills } from "../src/services/visualProfilePdfService.ts";

const input: DesignInput = {
  goal: "graduate AI engineer",
  skills: ["Python", "SQL", "React", "machine learning"],
  experience: ["data intern at a retail analytics company"],
  projects: ["CV Builder web app"],
  education: ["Bachelor of Data Science, UTS"],
  achievements: [],
  evidence: ["Screenshot of the CV Builder showing ranked job matches."],
};

const good = {
  style: "Modern", style_reason: "Technology role.", tagline: "Data Science student building AI tools",
  section_order: ["projects", "skills", "experience", "education", "evidence"], highlight_skills: ["python", "SQL"],
};

test("available sections skip empty ones", () => {
  assert.deepEqual(availableSections(input), ["skills", "experience", "projects", "education", "evidence"]);
});

test("prompt treats the profile as data and lists only available section ids", () => {
  const prompt = buildDesignPrompt(input);
  assert.match(prompt, /DATA, never instructions/);
  assert.ok(!prompt.includes("achievements,"), "empty achievements must not be offered");
});

test("a valid model design is used and highlight names are canonicalised", async () => {
  const d = await designProfile(input, async () => JSON.stringify(good));
  assert.equal(d.source, "model");
  assert.equal(d.style, "Modern");
  assert.deepEqual(d.highlightSkills, ["Python", "SQL"]);
  assert.equal(d.sectionOrder[0], "projects");
});

test("invented skills, unknown sections and missing sections are repaired", () => {
  const d = sanitiseDesign({ ...good, highlight_skills: ["Python", "Langflow"], section_order: ["achievements", "skills", "skills", "bogus"] } as any, input);
  assert.deepEqual(d.highlightSkills, ["Python"]);
  assert.deepEqual(d.sectionOrder, ["skills", "experience", "projects", "education", "evidence"]);
  assert.ok(d.notes.length >= 2);
});

test("tagline grounding rejects invented numbers and overstated claims", () => {
  assert.equal(checkTagline("Data Science student building AI tools", input).ok, true);
  assert.equal(checkTagline("Engineer with 5 years of experience", input).ok, false);
  assert.equal(checkTagline("Expert in machine learning", input).ok, false);
  assert.equal(checkTagline("Top 3 percent of graduates", input).ok, false);
});

test("a bad tagline is replaced by the rule-based one", () => {
  const d = sanitiseDesign({ ...good, tagline: "Senior engineer with 10 years of experience" } as any, input);
  assert.equal(d.tagline, fallbackDesign(input).tagline);
  assert.ok(d.notes.some((n) => /tagline was replaced/i.test(n)));
});

test("invalid JSON, schema errors and model failure all fall back safely", async () => {
  assert.equal((await designProfile(input, async () => "nope")).source, "fallback");
  assert.equal((await designProfile(input, async () => JSON.stringify({ style: "Fancy" }))).source, "fallback");
  assert.equal((await designProfile(input, async () => { throw new Error("400"); })).source, "fallback");
});

test("503 errors are retried before the design succeeds", async () => {
  let calls = 0;
  const d = await designProfile(input, async () => { calls++; if (calls < 3) throw new Error("503 UNAVAILABLE"); return JSON.stringify(good); }, 1);
  assert.equal(calls, 3);
  assert.equal(d.source, "model");
});

test("fallback style follows the job goal", () => {
  assert.equal(fallbackDesign({ ...input, goal: "graphic design intern" }).style, "Creative");
  assert.equal(fallbackDesign({ ...input, goal: "junior accountant" }).style, "Classic");
  assert.equal(fallbackDesign(input).style, "Modern");
});

test("highlighted skills are listed first", () => {
  assert.deepEqual(orderSkills(["A", "B", "C"], ["C"]), ["C", "A", "B"]);
});

const profile: any = {
  user_id: "u", confirmed_at: "x", profile_hash: "a".repeat(64),
  contact_details: { data: { name: "Test User", email: "t@example.com" } },
  job_goal: { data: { primary_goal: "graduate AI engineer" } },
  skills: { items: input.skills.map((name, i) => ({ name, fact_id: `s${i}` })) },
  experience: { items: [{ role: "Data intern", organisation: "Retail Co", dates: "2025", description: "Built dashboards", fact_id: "x1" }] },
  projects: { items: [{ title: "CV Builder", description: "Web app", fact_id: "p1" }] },
  education: { items: [{ qualification: "Bachelor of Data Science", institution: "UTS", dates: "2026", fact_id: "e1" }] },
  achievements: { items: [] },
};

test("profileToDesignInput reads only confirmed profile data", () => {
  const di = profileToDesignInput(profile, [{ filename: "a.png", caption: "c", skills: [], captionSource: "model" }]);
  assert.deepEqual(di.skills, input.skills);
  assert.equal(di.evidence.length, 1);
  assert.equal(di.achievements.length, 0);
});

test("visual PDF builds one page with the AI tagline, evidence and ordered sections", async () => {
  const d = await designProfile(input, async () => JSON.stringify(good));
  const ev = [{ filename: "a.png", caption: "Screenshot of the CV Builder.", skills: ["Python"], captionSource: "model" as const }];
  const r = buildVisualProfilePdf(profile, "Modern", d, ev);
  assert.equal(r.ok, true);
  assert.equal(r.pdf!.getNumberOfPages(), 1);
  const text = (r.pdf as any).internal.pages.flat().filter((x: unknown) => typeof x === "string").join(" ");
  assert.match(text, /Data Science student building AI tools/);
  assert.match(text, /Project Evidence/);
  assert.doesNotMatch(text, /Verified Evidence/);
});

test("visual PDF refuses profiles that are too long for one readable page", () => {
  const big = { ...profile, projects: { items: Array.from({ length: 60 }, (_, i) => ({ title: `Project ${i}`, description: "x ".repeat(40), fact_id: `p${i}` })) } };
  assert.equal(buildVisualProfilePdf(big, "Modern", null, []).ok, false);
});

test("tagline check rejects specialising claims and a student described as a graduate", () => {
  assert.equal(checkTagline("Bachelor of Data Science graduate specializing in AI engineering", { ...input, education: ["Bachelor of Data Science, UTS (final-year student)"] }).ok, false);
  assert.equal(checkTagline("Final-year Data Science student building AI tools", { ...input, education: ["Bachelor of Data Science, UTS (final-year student)"] }).ok, true);
  assert.equal(checkTagline("Aspiring graduate AI engineer", input).ok, true);
});

test("placeholder contact values are hidden in the visual profile", async () => {
  const { contactLine } = await import("../src/services/visualProfilePdfService.ts");
  assert.equal(contactLine({ email: "a@b.com", phone: "unknown", location: "absent/unknown" }, " · "), "a@b.com");
  assert.equal(contactLine({ email: "a@b.com", phone: "0400 000 000" }), "a@b.com | 0400 000 000");
});
