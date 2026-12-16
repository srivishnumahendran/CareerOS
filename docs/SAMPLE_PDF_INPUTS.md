# Final Sample PDF Inputs

These are the three final sample CVs to keep in `samples/`.

The first two samples must use the **same confirmed Liam Patel profile**. Do not create Liam twice between Sample 1 and Sample 2.

---

## Sample 1 — Liam Patel → Graduate AI Engineer

### Natural-language introduction

> My name is Liam Patel and my email is liam.patel@example.com. I am a third-year Bachelor of Computing Science student at the University of Technology Sydney. My skills are Python, pandas, NumPy, scikit-learn, PyTorch basics, SQL, Hugging Face Transformers basics, Git and Jupyter Notebook. I built a Coursework Retrieval Assistant for 43007 using Python, embeddings, FAISS, prompt design, an LLM API and Git. I also completed a Text Classification Study using Python, pandas, NumPy, scikit-learn, PyTorch basics and Hugging Face Transformers basics, where I compared precision and recall across model settings. I have no professional work experience. An activity I want to include is volunteering as a helper at a fictional UTS AI and Data Science Society workshop; this activity is synthetic and not a verified UTS record. I am looking for an AI Intern role.

### Expected profile result

- Contact: Liam Patel / liam.patel@example.com
- Education: Bachelor of Computing Science, University of Technology Sydney, third-year student
- Skills: Python, pandas, NumPy, scikit-learn, PyTorch basics, SQL, Hugging Face Transformers basics, Git, Jupyter Notebook
- Experience: confirmed none
- Projects: Coursework Retrieval Assistant; Text Classification Study
- Achievement/activity: fictional workshop-helper activity
- Job goal: AI Intern
- Completeness: 7/7

### Target job

Select:

`graduate_ai_engineer`

### Final PDF filename

`Liam_Patel_graduate_ai_engineer_CV.pdf`

Record the displayed Liam `profile_hash`.

---

## Sample 2 — SAME Liam Patel profile → Agentic AI Engineer

**Do not start a new candidate.**

Return to Job Matches using the already-confirmed Liam profile from Sample 1.

### Required check

The displayed `profile_hash` must be identical to Sample 1.

### Target job

Select:

`agentic_ai_engineer`

### Final PDF filename

`Liam_Patel_agentic_ai_engineer_CV.pdf`

### Comparison requirement

Compare Sample 1 and Sample 2 in:

- Professional Summary
- section order
- skills emphasis/order
- project emphasis/order
- target-job heading

Record the actual observations in `evaluation/two_cv_comparison.md`. Do not claim differences that are not visible.

---

## Sample 3 — Ethan Nguyen → Agentic AI Engineer

Start a **new candidate**.

### Natural-language introduction

> My name is Ethan Nguyen and my email is ethan.nguyen@example.com. I am a third-year Bachelor of Computing Science student in the Industry Degree Academy pathway at the University of Technology Sydney. My skills are Java, Python, SQL, REST APIs, Git, Docker basics, CI basics, unit testing and Jira-style task tracking. I work part-time as a Software Development Cadet at a fictional technology company, where I fix small backend issues, add automated tests, update API documentation, use a basic CI test pipeline and join sprint planning. I completed a Team Service Platform project using Java, REST APIs, PostgreSQL, JUnit and Git, where I implemented backend endpoints and wrote unit tests. I also built a Tool-Call Agent Prototype for 43007 using Python, structured tool calls, prompt design and JSON. An activity I want to include is helping organise a fictional student software showcase; this activity is synthetic and not a verified UTS record. I am looking for a Graduate Software Engineer role.

### Expected profile result

- Contact: Ethan Nguyen / ethan.nguyen@example.com
- Education: Bachelor of Computing Science, University of Technology Sydney, third-year Industry Degree Academy pathway
- Skills: Java, Python, SQL, REST APIs, Git, Docker basics, CI basics, unit testing, Jira-style task tracking
- Experience: Software Development Cadet at a fictional technology company
- Projects: Team Service Platform; Tool-Call Agent Prototype
- Achievement/activity: fictional student software-showcase activity
- Job goal: Graduate Software Engineer
- Completeness: 7/7

### Target job

Select:

`agentic_ai_engineer`

### Final PDF filename

`Ethan_Nguyen_agentic_ai_engineer_CV.pdf`

The Ethan profile hash must be different from Liam's.

---

## Final sample folder

Keep only the three designated candidate-facing samples plus the manifest and README:

```text
samples/
├── Liam_Patel_graduate_ai_engineer_CV.pdf
├── Liam_Patel_agentic_ai_engineer_CV.pdf
├── Ethan_Nguyen_agentic_ai_engineer_CV.pdf
├── sample_manifest.json
└── README.md
```
