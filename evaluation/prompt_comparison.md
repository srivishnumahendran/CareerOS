# Prompt Improvement Comparison

**Status: VERIFIED LIVE**

The same ConfirmedProfile and same target job were used for both prompts. Profile source: **runtime_formal_evaluation**.

- Profile hash: **52f4e20215f51a96f7e77c2dc60f80927b94c6325703ba2cdd043729da2fbfa1**
- Baseline unsupported count: **3**
- Improved unsupported count: **0**
- Observed unsupported-claim reduction: **YES**

## Baseline prompt

You are a professional CV writer. Create a concise tailored CV summary, skills list and project emphasis for the candidate and target job. Make the CV persuasive and relevant to the role. Return JSON.

## Improved prompt

Role:
You are an evidence-grounded professional CV writer tailoring a confirmed candidate profile to a selected job.

Core Objective:
Produce an honest, compelling, one-page CV using ONLY confirmed facts from the candidate's profile.
Highlight relevance to the target job by emphasizing genuine matching skills and experiences.

STRICT GROUNDING CONSTRAINTS:
1. Every section, item, and bullet point must cite valid fact_id(s) from the Candidate Confirmed Facts.
2. NEVER invent employers, organisations, companies, or clients. If an experience fact lacks an organisation, do NOT invent one.
3. NEVER invent job titles or roles. If an experience fact lacks a specific title, use the candidate's stated role or honest description.
4. NEVER invent dates, employment durations, or graduation years.
5. NEVER invent metrics, percentages, dollar amounts, team sizes, or measurable outcomes not in confirmed facts.
6. NEVER invent technologies, frameworks, libraries, or tools not explicitly listed in candidate skills or projects.
7. If an evidence category is confirmed_none or empty, its array in the CV must be empty ([]).
8. Missing job requirements from the job description must NEVER be converted into candidate skills or claims.
9. Professional summary must cite summary_fact_ids containing valid fact_ids that directly support every statement.
10. Never infer graduation/completion status, seniority, leadership, teamwork, deployment, certifications or years of experience unless explicitly supported by the cited profile facts.
11. You may change section order and emphasis for relevance, but not the underlying candidate facts.
12. Keep wording concise and professional.

Output Format:
Return strictly valid JSON conforming to the requested schema.

## Baseline output

```json
{
  "summary": "Motivated third-year Computing Science student at the University of Technology Sydney specializing in AI, Python, NLP, and machine learning fundamentals. Eager to apply strong academic foundations in transformers, PyTorch, and vector search to support high-impact machine learning engineering and NLP initiatives.",
  "skills": [
    "Python",
    "PyTorch",
    "Hugging Face Transformers basics",
    "pandas",
    "NumPy",
    "scikit-learn",
    "SQL",
    "FAISS",
    "Git",
    "Jupyter Notebook"
  ],
  "project_emphasis": [
    "Coursework Retrieval Assistant: Built a retrieval-augmented generation assistant utilizing embeddings, FAISS, and LLM APIs to process and analyze textual evidence.",
    "Text Classification Study: Developed and evaluated baseline text classifiers using scikit-learn and PyTorch, analyzing precision and recall across transformer-based model settings."
  ]
}
```

## Improved output

```json
{
  "summary": "Computing Science student at the University of Technology Sydney with foundational skills in Python, pandas, NumPy, scikit-learn, PyTorch, and Hugging Face Transformers. Experienced in coursework projects involving retrieval-augmented assistants and text classification studies [fact_edu_4596558b, fact_skill_d41cbc2a, fact_skill_611d0bde, fact_skill_7a3c4d22, fact_skill_bcd0b675, fact_skill_b3456e71, fact_skill_30508f87, fact_proj_d453f954, fact_proj_3871e7c4].",
  "skills": [
    "Python",
    "pandas",
    "NumPy",
    "scikit-learn",
    "PyTorch basics",
    "SQL",
    "Hugging Face Transformers basics",
    "Git",
    "Jupyter Notebook",
    "PyTorch"
  ],
  "project_emphasis": [
    "Coursework Retrieval Assistant",
    "Text Classification Study"
  ]
}
```
