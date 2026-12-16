/** TRUST_PROXY from the environment: unset/"false" = trust nobody, a hop count, or proxy-addr names/CIDRs ("loopback, uniquelocal"). "true" is refused: it would trust spoofed X-Forwarded-For. */
export function parseTrustProxy(value: string | undefined): boolean | number | string {
  const v = (value ?? "").trim();
  if (!v || v.toLowerCase() === "false") return false;
  if (v.toLowerCase() === "true") throw new Error("TRUST_PROXY=true would trust any client's X-Forwarded-For; name the proxy instead (e.g. loopback, uniquelocal).");
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}
