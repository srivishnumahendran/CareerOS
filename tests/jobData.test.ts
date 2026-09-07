import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { JobRecordSchema } from "../src/types/schemas.ts";
import {
  loadJobsFromJsonl,
  getAllJobs,
  getJobByDocumentId,
  clearJobCache,
} from "../src/services/jobService.ts";

const EXPECTED_DOCUMENT_IDS = [
  "graduate_ai_engineer",
  "computer_vision_engineer",
  "trust_safety_ml_engineer",
  "healthcare_ml_engineer",
  "recommendation_systems_ml_engineer",
  "nlp_multimodal_ml_engineer",
  "rag_agent_engineer",
  "agentic_ai_engineer",
  "agentic_ai_data_scientist",
] as const;

beforeEach(() => {
  clearJobCache();
});

test("A. jobs.jsonl loads successfully without throwing", () => {
  assert.doesNotThrow(() => {
    const jobs = loadJobsFromJsonl();
    assert.ok(Array.isArray(jobs));
  });
});

test("B. exactly 9 jobs are returned from the supplied dataset", () => {
  const jobs = getAllJobs();
  assert.equal(jobs.length, 9, "Dataset must yield exactly 9 job records");
});

test("C. all 9 document_id values are unique across the dataset", () => {
  const jobs = getAllJobs();
  const documentIds = jobs.map((job) => job.document_id);
  const uniqueIds = new Set(documentIds);
  assert.equal(uniqueIds.size, 9, "Every job record must possess a distinct document_id");
});

test("D. every supplied record validates strictly against JobRecordSchema", () => {
  const jobs = getAllJobs();
  for (const job of jobs) {
    const result = JobRecordSchema.safeParse(job);
    assert.ok(result.success, `Job ${job.document_id} failed schema validation`);
    // Ensure no unrequested inferred fields exist on validated record
    const validKeys = [
      "document_id",
      "title",
      "location",
      "job_type",
      "salary",
      "benefits",
      "description",
    ];
    for (const key of Object.keys(job)) {
      assert.ok(validKeys.includes(key), `Unexpected field ${key} found on job ${job.document_id}`);
    }
  }
});

test("E. source order from data/jobs.jsonl is strictly preserved", () => {
  const jobs = getAllJobs();
  const loadedIds = jobs.map((job) => job.document_id);
  assert.deepEqual(
    loadedIds,
    EXPECTED_DOCUMENT_IDS,
    "Loaded records must follow the exact order in data/jobs.jsonl"
  );
});

test("F. getJobByDocumentId returns the correct record for a known document_id", () => {
  const job = getJobByDocumentId("graduate_ai_engineer");
  assert.ok(job, "Expected to find graduate_ai_engineer");
  assert.equal(job.document_id, "graduate_ai_engineer");
  assert.equal(job.title, "Graduate AI Engineer");
  assert.equal(job.location, "Alexandria, Sydney NSW");
  assert.equal(job.job_type, "Full time");
  assert.equal(job.salary, "$120,000 – $130,000 per year");
  assert.ok(job.benefits.length > 0);
});

test("G. getJobByDocumentId handles an unknown document_id correctly by returning undefined", () => {
  const result = getJobByDocumentId("non_existent_document_id");
  assert.equal(result, undefined, "Non-existent document_id should return undefined");
});

test("H. at least one source record with salary=null remains null after loading, and null job_type remains null", () => {
  const cvEngineer = getJobByDocumentId("computer_vision_engineer");
  assert.ok(cvEngineer, "computer_vision_engineer must exist");
  assert.equal(cvEngineer.salary, null, "Salary must remain null when null in source");

  const trustSafety = getJobByDocumentId("trust_safety_ml_engineer");
  assert.ok(trustSafety);
  assert.equal(trustSafety.salary, null);

  const dataScientist = getJobByDocumentId("agentic_ai_data_scientist");
  assert.ok(dataScientist);
  assert.equal(dataScientist.salary, null, "agentic_ai_data_scientist salary must remain null");
  assert.equal(dataScientist.job_type, null, "agentic_ai_data_scientist job_type must remain null");
});

test("I. empty benefits arrays remain valid and are not artificially populated", () => {
  const cvEngineer = getJobByDocumentId("computer_vision_engineer");
  assert.ok(cvEngineer);
  assert.ok(Array.isArray(cvEngineer.benefits));
  assert.equal(cvEngineer.benefits.length, 0, "Benefits array must remain empty []");

  const trustSafety = getJobByDocumentId("trust_safety_ml_engineer");
  assert.ok(trustSafety);
  assert.equal(trustSafety.benefits.length, 0);

  const nlpEngineer = getJobByDocumentId("nlp_multimodal_ml_engineer");
  assert.ok(nlpEngineer);
  assert.equal(nlpEngineer.benefits.length, 0);
});

test("J1. malformed JSONL line is rejected with a clear error", () => {
  const fixturePath = path.resolve(process.cwd(), "tests/fixtures/malformed_json.jsonl");
  assert.throws(
    () => {
      loadJobsFromJsonl(fixturePath);
    },
    (err: Error) => {
      assert.ok(err.message.includes("Failed to parse JSONL line 2"));
      return true;
    }
  );
});

test("J2. record violating JobRecordSchema is rejected with a clear error", () => {
  const fixturePath = path.resolve(process.cwd(), "tests/fixtures/invalid_schema.jsonl");
  assert.throws(
    () => {
      loadJobsFromJsonl(fixturePath);
    },
    (err: Error) => {
      assert.ok(err.message.includes("Validation failed for record at line 2"));
      return true;
    }
  );
});

test("J3. duplicate document_id across records is rejected with a clear error", () => {
  const fixturePath = path.resolve(process.cwd(), "tests/fixtures/duplicate_id.jsonl");
  assert.throws(
    () => {
      loadJobsFromJsonl(fixturePath);
    },
    (err: Error) => {
      assert.ok(err.message.includes("Duplicate document_id \"duplicate_job\""));
      return true;
    }
  );
});

test("J4. record containing unexpected fields is rejected with a validation error (strict schema)", () => {
  const fixturePath = path.resolve(process.cwd(), "tests/fixtures/unexpected_field.jsonl");
  assert.throws(
    () => {
      loadJobsFromJsonl(fixturePath);
    },
    (err: Error) => {
      assert.ok(err.message.includes("Validation failed for record at line 1"));
      assert.ok(err.message.includes("unrecognized_keys") || err.message.includes("unexpected_field"));
      return true;
    }
  );
});
