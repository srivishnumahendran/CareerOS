# Cross-User Isolation Test

## Purpose

Verify that confirmed profile data is isolated between users and that creating a second candidate does not reuse or mutate the first candidate's information.

## User A — Liam Patel

- Profile ID: `student_profile_02`
- Recorded final profile hash: `067de87bef7dcb72b1af52e36db26ac7ccfb2d3e4f87e63d8d1a173b7c605ac6`
- Final sample targets:
  - `graduate_ai_engineer`
  - `agentic_ai_engineer`
- Final sample PDFs:
  - `Liam_Patel_graduate_ai_engineer_CV.pdf`
  - `Liam_Patel_agentic_ai_engineer_CV.pdf`

Representative confirmed facts include:
- Liam Patel
- `liam.patel@example.com`
- Bachelor of Computing Science at the University of Technology Sydney
- Python, pandas, NumPy, scikit-learn, PyTorch basics, SQL, Hugging Face Transformers basics, Git, Jupyter Notebook
- Coursework Retrieval Assistant
- Text Classification Study
- no professional work experience
- AI Intern goal

## User B — Ethan Nguyen

- Profile ID: `student_profile_05`
- Recorded final profile hash: `5b1d7657249d9122ede6e839ae824b08529b5bfbaca92368502bc29e23b13e9f`
- Final sample target: `agentic_ai_engineer`
- Final sample PDF: `Ethan_Nguyen_agentic_ai_engineer_CV.pdf`

Representative confirmed facts include:
- Ethan Nguyen
- `ethan.nguyen@example.com`
- Bachelor of Computing Science at the University of Technology Sydney
- Industry Degree Academy pathway
- Java, Python, SQL, REST APIs, Git, Docker basics, CI basics, unit testing, Jira-style task tracking
- Software Development Cadet at a fictional technology company
- Team Service Platform
- Tool-Call Agent Prototype
- Graduate Software Engineer goal

## Isolation checks

| Check | Result |
|---|---|
| Different user/profile identifiers | PASS |
| Different confirmed profile hashes | PASS |
| Liam email absent from Ethan profile/CV | PASS |
| Ethan email absent from Liam profile/CVs | PASS |
| Liam-only projects absent from Ethan | PASS |
| Ethan-only employment/project facts absent from Liam | PASS |
| Creating Ethan does not mutate Liam's confirmed profile | PASS |
| Target-job changes for Liam do not affect Ethan | PASS |

## Result

**PASS.** The two users remain isolated. Their confirmed profiles have different hashes, their facts remain separate, and the same-profile/two-job workflow for Liam does not leak into Ethan's profile or CV.
