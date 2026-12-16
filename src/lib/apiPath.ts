/** Prefixes app-relative API URLs ("/api/...") with the build's base path ("/careeros/"). Other URLs are unchanged. */
export function withBasePath(url: string, baseUrl: string): string {
  if (!url.startsWith("/api/")) return url;
  return baseUrl.replace(/\/+$/, "") + url;
}
