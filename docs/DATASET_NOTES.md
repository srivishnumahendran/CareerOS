# Dataset Notes & Inspection Evidence

This document records the empirical observations, structure, and characteristics of the supplied assessment datasets placed in `data/`.

## 1. Job Postings Dataset (`data/jobs.jsonl`)

- **Total Records**: Exactly 9 job records.
- **Source Format**: Line-delimited JSON (JSONL).
- **Exact Document IDs** (in original source order):
  1. `graduate_ai_engineer`
  2. `computer_vision_engineer`
  3. `trust_safety_ml_engineer`
  4. `healthcare_ml_engineer`
  5. `recommendation_systems_ml_engineer`
  6. `nlp_multimodal_ml_engineer`
  7. `rag_agent_engineer`
  8. `agentic_ai_engineer`
  9. `agentic_ai_data_scientist`

### Actual JobRecord Fields
Every record in `data/jobs.jsonl` contains exactly the following 7 top-level keys:
- `document_id` (`string`): Unique slug identifying the job posting (e.g. `"graduate_ai_engineer"`).
- `title` (`string`): The advertised position title (e.g. `"Graduate AI Engineer"`).
- `location` (`string`): Workplace location / mode (e.g. `"Alexandria, Sydney NSW"`, `"Sydney NSW (Remote)"`, `"Sydney NSW 2000 (Hybrid)"`).
- `job_type` (`string | null`): Employment contract type (e.g. `"Full time"`, `"Permanent, full-time"`, `"Graduate"`). *Observation*: In record 9 (`agentic_ai_data_scientist`), `job_type` is explicitly `null`.
- `salary` (`string | null`): Stated remuneration. Record 1 (`graduate_ai_engineer`) specifies `"$120,000 – $130,000 per year"`. All other 8 records have `salary: null`.
- `benefits` (`string[]`): Listed perks. 4 records have non-empty arrays (e.g. `["Free food", "Birthday leave"]`), and 4 records have empty arrays (`[]`).
- `description` (`string`): Comprehensive prose encompassing role overview ("About the role:"), day-to-day duties ("Responsibilities:"), and hiring requirements ("Requirements:" / "Minimum qualifications:").

*Structural Integrity Note*: No external inferred fields (such as `company`, `requirements` array, `skills` array, or `responsibilities` array) exist in the source JSONL. Responsibilities and requirements are conveyed directly within the narrative `description`. The application's `JobRecordSchema` enforces `.strict()` object validation so that any unexpected or unmodeled keys are rejected with validation errors rather than silently accepted or stripped.

---

## 2. Synthetic Student Profiles Dataset (`data/student_profiles.jsonl`)

- **Total Records**: Exactly 5 synthetic profile records (`student_profile_01` through `student_profile_05`).
- **Profile Names**: Maya Chen, Liam Patel, Sofia Williams, Noah Ibrahim, Ethan Nguyen.
- **Purpose**: Serves as synthetic ground-truth reference facts. Each profile defines verified facts (degree, program mode, faculty, campus, coursework highlights, technical skills, skill evidence sources linking skills to projects/roles, project summaries, casual/volunteer/cadet work experience, activities, target roles, and availability). In future milestones, these records will be used to construct automated benchmark tests and evaluate factual groundedness without using real student data.
- **Application Role**: This file is **not** active application user state and must not be automatically loaded to populate an interactive user session.

---

## 3. Synthetic Student Introductions Dataset (`data/student_introductions.jsonl`)

- **Total Records**: Exactly 5 synthetic introduction records (`student_profile_01` through `student_profile_05`).
- **Purpose**: Provides raw, unconfirmed natural-language self-introductions paired with a classification status (`"clear after confirmation"` or `"requires a target-role follow-up"`). Used to evaluate and test the conversational intake agent, follow-up clarification generator, and structured profile extraction workflows in subsequent milestones.

---

## 4. Synthetic Assessment Data Statement

As detailed in `data/README.md`, all records in `data/student_profiles.jsonl` and `data/student_introductions.jsonl` are synthetic fictional constructs developed specifically for Assessment 1 testing. They reflect a plausible third-year UTS Faculty of Engineering and Information Technology Computing Science tutorial cohort and do not represent real students, actual university transcripts, or verified enrollment records. All names, URLs, organizations, and contact details are synthetic placeholders.
