#!/usr/bin/env python3
"""Add the CareerOS route to TraceLens's Caddyfile. Deterministic, and refuses anything unexpected.

  python3 patch_tracelens_caddyfile.py <in Caddyfile> <out Caddyfile>

Two changes, nothing else:
1. TraceLens's site-wide `header` block gets a path matcher so it no longer applies under /careeros.
   (It contains `-Server`, which makes Caddy apply it when the response is written, after any
   route-level header, so it cannot be overridden from inside the CareerOS route.)
   TraceLens's own URLs keep exactly the same headers.
2. A /careeros route is inserted just before TraceLens's reverse_proxy, with CareerOS's own headers.
The input must be the known TraceLens version (SHA-256 below); otherwise nothing is written.
"""
import hashlib, sys

EXPECTED_SHA256 = "509bf9d3f3ed1bd749398edfc9608934a4a2268ae275129ba3c639910a40e57b"
HEADER_ANCHOR = "\n\theader {\n\t\t# Same-origin only."
PROXY_ANCHOR = "\n\treverse_proxy tracelens:8502\n"
CAREEROS_BLOCK = """
	# ---- CareerOS: separate Compose project in /opt/careeros, served at /careeros/ ----
	# To detach: restore Caddyfile.before-careeros and restart Caddy (see CareerOS docs/DEPLOYMENT.md).
	redir /careeros /careeros/ 308
	handle /careeros/* {
		# CareerOS's own policy: it needs inline styles (React/motion) and the microphone
		# (Interview Practice recording), both of which TraceLens's policy forbids.
		header {
			Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
			Permissions-Policy "camera=(), microphone=(self), geolocation=(), interest-cohort=()"
			X-Content-Type-Options nosniff
			Referrer-Policy no-referrer
			X-Frame-Options DENY
			-Server
		}
		reverse_proxy careeros:3000
	}
	# ---- end CareerOS ----
"""

def main(src: str, dst: str) -> None:
    data = open(src, "rb").read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != EXPECTED_SHA256:
        sys.exit(f"Refusing: {src} is not the expected TraceLens Caddyfile (sha256 {digest}).")
    text = data.decode()
    assert text.count(HEADER_ANCHOR) == 1 and text.count(PROXY_ANCHOR) == 1, "anchors not found exactly once"
    text = text.replace(HEADER_ANCHOR,
        "\n\t# CareerOS is served under /careeros with its own headers (see the CareerOS block below)."
        "\n\t@tracelens_paths not path /careeros /careeros/*"
        "\n\theader @tracelens_paths {\n\t\t# Same-origin only.", 1)
    text = text.replace(PROXY_ANCHOR, "\n" + CAREEROS_BLOCK + PROXY_ANCHOR, 1)
    open(dst, "w").write(text)
    print(f"Wrote {dst} (sha256 {hashlib.sha256(text.encode()).hexdigest()})")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
