/**
 * Optional URL prefix when CareerOS is served below a path on a shared host (e.g. "/careeros").
 * Empty (the default) serves at the site root, exactly as before. Only one lowercase segment is accepted.
 */
export function normaliseBasePath(value: string | undefined): string {
  const v = (value ?? "").trim().replace(/\/+$/, "");
  if (!v) return "";
  if (!/^\/[a-z0-9][a-z0-9-]*$/.test(v)) throw new Error(`BASE_PATH must look like /careeros (got "${value}").`);
  return v;
}

export const BASE_PATH = normaliseBasePath(process.env.BASE_PATH);
