# Deterministic Profile Domain Model & State Architecture

This document describes the runtime profile domain model, multi-user isolation, provenance tracking, deterministic completeness logic, and immutable confirmation mechanism implemented in milestone **P03** for the Evidence-Based AI CV Builder.

---

## 1. The Seven Required Profile Categories

To construct a truthful, evidence-backed CV, the user's profile must resolve seven mandatory categories:

1. **Contact Details (`contact_details`)**: Identity information consisting of a full name, valid email address, and optional phone, location, and web links.
2. **Education (`education`)**: Academic degrees, qualifications, institutions, dates, locations, and optional details.
3. **Skills (`skills`)**: Technical proficiencies, tools, frameworks, and domain expertise.
4. **Experience (`experience`)**: Work history, roles, organisations, employment type, employment dates, and descriptive evidence.
5. **Projects (`projects`)**: Technical projects, titles, context, descriptions, and technologies used.
6. **Achievements (`achievements`)**: Awards, recognitions, competition rankings, or academic honors.
7. **Job Goal (`job_goal`)**: The candidate's primary target role or career objective, with optional supporting preferences (e.g. location, domain focus).

---

## 2. Modeling Unknown Information vs. Confirmed Absence

A fundamental requirement of the profile model is that **unknown information must never be conflated with confirmed absence**:

- **`unknown`**: The system has not yet established whether the candidate has information for this section. All sections start in this state when a session is created.
- **`provided`**: The candidate has provided one or more factual items (or structured details) for this section.
- **`confirmed_none`**: The candidate has explicitly stated that they have no relevant items or history to include for this section (e.g. a career changer with no formal degree, or a fresh graduate with no commercial employment experience). This state requires an explicit `source_turn_id` proving that the candidate actively confirmed absence.

### Critical Invariant: Empty Array $\neq$ Confirmed Absence
An empty list (`items: []`) with `status: "unknown"` **does NOT satisfy completeness**. The system will never silently convert empty arrays or unasked sections into `confirmed_none`.

An unasked / empty section represents an unexplored domain: the system does not yet know whether the candidate has relevant facts, so completeness remains unresolved and follow-up inquiry is required. In contrast, `confirmed_none` represents an explicit, verified confirmation from the candidate (backed by a user turn) that no facts exist.

### Contradiction Protection for `confirmed_none`
To protect candidate profile integrity, `markSectionConfirmedNone` incorporates strict contradiction protection:
- If a section already contains one or more confirmed facts (`items.length > 0`), any subsequent call to mark that section as `confirmed_none` is **rejected with an error**.
- The service will **never silently erase or overwrite existing facts** when absence is mistakenly or spuriously asserted.
- If a user who previously asserted `confirmed_none` subsequently supplies a genuine factual item before final profile confirmation, the section safely transitions from `confirmed_none` $\rightarrow$ `provided`: the new fact is appended, the status becomes `provided`, and the previous `confirmed_none_turn_id` is cleared.

---

## 3. Categories Eligible for `confirmed_none`

The model distinguishes between categories where absence is legitimate versus categories where absence is invalid for a usable profile:

| Category | Can be `confirmed_none`? | Completeness Requirement |
| :--- | :---: | :--- |
| **`contact_details`** | **NO** | Must be `provided` with non-empty `name` and valid `email`. |
| **`education`** | **YES** | At least one `EducationFact` provided OR explicitly `confirmed_none`. |
| **`skills`** | **YES** | At least one `SkillFact` provided OR explicitly `confirmed_none`. |
| **`experience`** | **YES** | At least one `ExperienceFact` provided OR explicitly `confirmed_none`. |
| **`projects`** | **YES** | At least one `ProjectFact` provided OR explicitly `confirmed_none`. |
| **`achievements`** | **YES** | At least one `AchievementFact` provided OR explicitly `confirmed_none`. |
| **`job_goal`** | **NO** | Must be `provided` with a non-empty `primary_goal`. |

Attempts to invoke `markSectionConfirmedNone` on `contact_details` or `job_goal` are strictly rejected by both TypeScript types and runtime assertion checks.

---

## 4. Deterministic Completeness & Partial-Fact Preservation Rules

A candidate's journey is conversational and spans multiple conversational turns. A user may introduce themselves in pieces (e.g. "My name is Jane Doe" in turn 1, then "My email is jane.doe@example.com" in turn 2, or expressing preferences like "I want remote work in Sydney" before settling on a primary role).

### Partial Contact Details Preservation
- Calling `setContactDetails` with partial fields (e.g. name only, email only, name + phone) stores those fields immediately and sets `status = "provided"`.
- Subsequent updates **merge** incoming fields with existing fields rather than overwriting or deleting earlier confirmed fields.
- Provenance (`source_turn_ids`) accumulates all turns contributing to the contact details.
- A stable, server-generated `fact_id` (e.g. `fact_contact_a1b2c3d4`) is assigned and preserved across incremental merges.
- Malformed explicit email addresses (non-empty strings failing format validation) are strictly rejected to prevent state corruption.
- **Completeness Evaluation**: While partial contact data is preserved, the `contact_details` category is only marked `resolved: true` when **both** a non-empty `name` and a valid `email` are present.

### Partial Job Goal Preservation
- Calling `setJobGoal` with supporting preferences prior to specifying `primary_goal` is fully supported; preferences are stored and `status` becomes `provided`.
- Subsequent calls merge newly provided fields (such as `primary_goal` or additional preferences) with existing data.
- Provenance (`source_turn_ids`) accumulates across turns.
- A stable, server-generated `fact_id` (e.g. `fact_goal_e5f6g7h8`) is assigned and preserved across merges.
- **Completeness Evaluation**: While partial preferences are preserved, `job_goal` is only marked `resolved: true` when a non-empty `primary_goal` is present.

### Evaluation Function (`calculateProfileCompleteness`)
Completeness is evaluated deterministically without relying on LLM interpretations:

1. **`contact_details`**:
   - `status === "provided"`
   - `data.name` is non-empty string (`trim().length > 0`)
   - `data.email` passes regex validation (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`)
2. **`education`**:
   - `(status === "provided" && items.length > 0) || status === "confirmed_none"`
3. **`skills`**:
   - `(status === "provided" && items.length > 0) || status === "confirmed_none"`
4. **`experience`**:
   - `(status === "provided" && items.length > 0) || status === "confirmed_none"`
5. **`projects`**:
   - `(status === "provided" && items.length > 0) || status === "confirmed_none"`
6. **`achievements`**:
   - `(status === "provided" && items.length > 0) || status === "confirmed_none"`
7. **`job_goal`**:
   - `status === "provided"`
   - `data.primary_goal` is non-empty string (`trim().length > 0`)

The service outputs a structured `ProfileCompletenessReport`:
```typescript
{
  complete: boolean;
  categories: Record<ProfileCategory, CategoryCompleteness>;
  unresolved_categories: ProfileCategory[];
  reasons: Record<ProfileCategory, string | undefined>;
}
```

---

## 5. Fact Provenance & Server-Generated IDs

To eliminate hallucinations and maintain evidence traceability:
1. **Source Turns (`UserTurn`)**:
   Every message submitted by a candidate is recorded as a `UserTurn`:
   - `turn_id`: Server-generated identifier (`turn_<index>_<hex>`).
   - `user_id`: Target candidate session.
   - `turn_type`: `"introduction"` | `"follow_up"` | `"correction"`.
   - `raw_text`: The verbatim user text.
   - `timestamp`: ISO timestamp.
2. **Fact Provenance (`FactProvenance`)**:
   Every candidate fact (`EducationFact`, `SkillFact`, `ExperienceFact`, `ProjectFact`, `AchievementFact`) possesses:
   - `fact_id`: Server-generated unique identifier (e.g. `fact_edu_8a4f12bc`).
   - `source_turn_ids`: Array of turn IDs from which this fact was extracted or refined.
3. **Strict Session Provenance Enforcement**:
   The profile service verifies that every `source_turn_id` supplied exists in the user's session. Using turn IDs from another user or nonexistent turn IDs throws an immediate descriptive error.

---

## 6. Multi-User Session Isolation

The profile state service manages sessions in an in-memory `Map<string, UserProfileSession>`:
- Each candidate receives a distinct `user_id` upon session creation via `createUserSession()`.
- State operations (`addUserTurn`, `addSkillFact`, `setContactDetails`, `confirmProfile`, etc.) require a valid `userId`.
- No shared global `currentProfile` object exists.
- Turns, facts, and profile drafts belonging to User A are physically isolated from User B.

---

## 7. Confirmation, Locking, and the `profile_hash`

When a candidate finishes providing details:
1. `confirmProfile(userId)` executes deterministic completeness validation.
2. If any category remains unresolved, confirmation is aborted with a detailed error listing the unresolved categories and specific reasons.
3. If complete, an immutable `ConfirmedProfile` snapshot is generated:
   - Sets `is_locked = true` on the session. Any subsequent attempts to add turns or mutate facts will throw an error.
   - Computes a deterministic SHA-256 `profile_hash` over the canonical representation of factual profile content (`user_id`, `contact_details`, `education`, `skills`, `experience`, `projects`, `achievements`, `job_goal`).
   - **Exclusion of Volatile Fields**: Volatile metadata like `confirmed_at` is strictly omitted from the payload used to generate `profile_hash`.
4. **Purpose of `profile_hash`**:
   Guarantees factual consistency across job applications:
   $$\text{profile\_hash}_{\text{before Job A}} = \text{profile\_hash}_{\text{after Job A}} = \text{profile\_hash}_{\text{before Job B}}$$
   Tailoring a CV to different job descriptions can never mutate or invent candidate facts.
5. **Immutability Protection**:
   Retrieved snapshots are deep-frozen (`Object.freeze`) and cloned to prevent external callers from mutating stored snapshots.

---

## 8. Why `data/student_profiles.jsonl` is NOT Runtime State

The assessment repository supplies:
- `data/student_profiles.jsonl` (Maya, Liam, Sofia, Noah, Ethan)
- `data/student_introductions.jsonl`

These files are **synthetic benchmark datasets** designed for automated evaluation and regression testing. They are **NOT** runtime user state:
- No user session automatically imports or seeds Maya, Liam, etc.
- The profile service is built for arbitrary future candidates with any educational background, work history, or skill set.
- An automated test (`tests/profileState.test.ts` test W) statically and dynamically enforces that `profileService.ts` contains no references, imports, or hardcoded names from `student_profiles.jsonl`.
