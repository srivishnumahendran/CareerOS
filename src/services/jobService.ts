import fs from "node:fs";
import path from "node:path";
import { JobRecord, JobRecordSchema } from "../types/schemas.ts";

export const DEFAULT_JOBS_FILE_PATH = path.resolve(process.cwd(), "data/jobs.jsonl");

export interface LoadJobsOptions {
  /**
   * Specific expected count of records to verify (defaults to 9 when loading default data/jobs.jsonl)
   */
  expectedCount?: number;
}

let cachedJobs: JobRecord[] | null = null;

/**
 * Resets the in-memory jobs cache (useful for testing).
 */
export function clearJobCache(): void {
  cachedJobs = null;
}

/**
 * Loads, parses, and validates job records line-by-line from a JSONL file.
 *
 * Enforces:
 * - Clear error if file is missing
 * - Clear error if JSON syntax is malformed
 * - Clear error if a record fails JobRecordSchema validation
 * - Clear error on duplicate document_id
 * - Ignores only genuinely blank lines
 * - Preserves original source order
 * - Verifies expected record count (defaults to 9 for the primary dataset)
 */
export function loadJobsFromJsonl(
  filePath: string = DEFAULT_JOBS_FILE_PATH,
  options: LoadJobsOptions = {}
): JobRecord[] {
  const resolvedPath = path.resolve(process.cwd(), filePath);

  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Jobs dataset file not found at path: ${resolvedPath}`);
  }

  const fileContent = fs.readFileSync(resolvedPath, "utf-8");
  const lines = fileContent.split(/\r?\n/);
  const records: JobRecord[] = [];
  const seenIds = new Set<string>();

  for (let index = 0; index < lines.length; index++) {
    const rawLine = lines[index];
    const lineNumber = index + 1;

    // Ignore only genuinely blank lines
    if (rawLine.trim() === "") {
      continue;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawLine);
    } catch (parseError) {
      throw new Error(
        `Failed to parse JSONL line ${lineNumber} in ${filePath}: ${(parseError as Error).message}`
      );
    }

    const validationResult = JobRecordSchema.safeParse(parsedJson);
    if (!validationResult.success) {
      const issueDetails = validationResult.error.issues
        .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
        .join(", ");
      throw new Error(
        `Validation failed for record at line ${lineNumber} in ${filePath}: ${issueDetails}`
      );
    }

    const record = validationResult.data;
    if (seenIds.has(record.document_id)) {
      throw new Error(
        `Duplicate document_id "${record.document_id}" detected at line ${lineNumber} in ${filePath}`
      );
    }

    seenIds.add(record.document_id);
    records.push(record);
  }

  // Determine expected count: explicitly supplied option, or 9 if loading the primary dataset
  const isDefaultDataset = resolvedPath === DEFAULT_JOBS_FILE_PATH;
  const expectedCount = options.expectedCount ?? (isDefaultDataset ? 9 : undefined);

  if (expectedCount !== undefined && records.length !== expectedCount) {
    throw new Error(
      `Expected exactly ${expectedCount} job records, but loaded ${records.length} from ${filePath}`
    );
  }

  return records;
}

/**
 * Returns all validated jobs from the dataset.
 * Caches the parsed dataset in memory unless reload is requested or a custom filePath is specified.
 */
export function getAllJobs(options?: { reload?: boolean; filePath?: string }): JobRecord[] {
  if (options?.reload || options?.filePath || !cachedJobs) {
    const jobs = loadJobsFromJsonl(options?.filePath);
    if (!options?.filePath) {
      cachedJobs = jobs;
    }
    return jobs;
  }
  return cachedJobs;
}

/**
 * Retrieves a single validated JobRecord by its document_id.
 * Returns undefined if no record with the given document_id exists.
 */
export function getJobByDocumentId(
  documentId: string,
  options?: { filePath?: string }
): JobRecord | undefined {
  const jobs = getAllJobs(options);
  return jobs.find((job) => job.document_id === documentId);
}
