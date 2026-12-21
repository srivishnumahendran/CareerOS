#!/usr/bin/env bash
# Build and verify the CareerOS production image, then save it as a release archive.
#   bash scripts/verify_docker.sh                    # served at the site root
#   BASE_PATH=/careeros bash scripts/verify_docker.sh  # served below /careeros (shared TraceLens host)
# The checks use a throwaway container with AI DISABLED, no .env and a dummy key value, so they cost nothing and need no real key.
# Output: outputs/release/careeros-<tag>.tar.gz (+ .sha256, .json). deploy/lightsail/ship-image.sh ships exactly that.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v docker >/dev/null || export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"

IMAGE_INPUTS=(Dockerfile .dockerignore package.json package-lock.json index.html vite.config.ts tsconfig.json server.ts src data evaluation)
REV=$(git rev-parse HEAD)
if [ -n "$(git status --porcelain -- "${IMAGE_INPUTS[@]}")" ]; then
  echo "Uncommitted changes in image inputs. Commit first: a release must map to one commit." >&2; exit 1
fi
BP=${BASE_PATH:-}
TAG=${REV:0:12}${BP:+-${BP#/}}
REL=outputs/release; mkdir -p "$REL"
PROJECT=careeros-verify; PORT=3901; BASE=http://127.0.0.1:$PORT$BP
fail() { echo "FAIL: $*" >&2; docker compose -p $PROJECT down -v >/dev/null 2>&1 || true; exit 1; }
ok() { echo "PASS: $*"; }

echo "== Build careeros:$TAG from $REV"
docker build --platform linux/amd64 --build-arg CAREEROS_REVISION="$REV" --build-arg BASE_PATH="$BP" -t "careeros:$TAG" . >/dev/null
IMAGE_ID=$(docker image inspect "careeros:$TAG" --format '{{.Id}}')
echo "image $IMAGE_ID ($(docker image inspect "careeros:$TAG" --format '{{.Size}}' | awk '{printf "%.0f MB", $1/1e6}'))"
docker image inspect "careeros:$TAG" --format '{{json .Config.Env}}' | grep -q GEMINI_API_KEY && fail "image environment contains GEMINI_API_KEY"
ok "no API key in the image environment"

echo "== Run (AI disabled, no .env, read-only root filesystem)"
docker compose -p $PROJECT down -v >/dev/null 2>&1 || true
CAREEROS_TAG=$TAG VERIFY_PORT=$PORT docker compose -p $PROJECT -f - up -d >/dev/null <<YAML
services:
  careeros:
    image: careeros:$TAG
    ports: ["127.0.0.1:$PORT:3000"]
    environment: { AI_ENABLED: "false", GEMINI_API_KEY: "dummy-not-a-real-key", TRUST_PROXY: "false" }  # kill switch rejects before any provider call
    read_only: true
    tmpfs: ["/tmp:size=64m"]
YAML
for i in $(seq 1 40); do curl -sf -o /dev/null $BASE/api/ready && break; sleep 0.5; [ $i = 40 ] && fail "not ready after 20 s"; done
ok "ready"
CID=$(docker compose -p $PROJECT ps -q careeros)

health=$(curl -sf $BASE/api/health)
echo "$health" | grep -q "\"build\":\"$REV\"" || fail "health does not report build $REV"
ok "health reports build $REV"
[ "$(docker exec "$CID" id -u)" != 0 ] || fail "runs as root"; ok "runs as non-root uid $(docker exec "$CID" id -u)"
docker exec "$CID" sh -c 'touch /app/probe' 2>/dev/null && fail "application files are writable"; ok "application files read-only"
[ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/some/deep/route)" = 200 ] || fail "SPA deep route"; ok "direct navigation serves the app"
icon=$(curl -sf $BASE/ | sed -nE 's/.*<link rel="icon"[^>]*href="([^"]+)".*/\1/p')
[[ "$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "http://127.0.0.1:$PORT$icon")" == "200 image/svg+xml"* ]] || fail "favicon ($icon)"; ok "favicon served at $icon"
if [ -n "$BP" ]; then
  grep -q "src=\"$BP/assets/" <(curl -sf $BASE/) || fail "assets not under $BP"; ok "assets are under $BP/"
  [ "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://127.0.0.1:$PORT$BP)" = "301 http://127.0.0.1:$PORT$BP/" ] || fail "$BP does not redirect to $BP/"; ok "$BP redirects to $BP/"
  [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$PORT/api/ready)" = 404 ] || fail "app answers outside $BP"; ok "nothing is served outside $BP"
  curl -s -D - -o /dev/null -H 'content-type: application/json' -d '{}' $BASE/api/profile/start | grep -qi "set-cookie: careeros_sid=.*Path=$BP/api" || fail "cookie path"; ok "session cookie is scoped to $BP/api"
fi

jar=$(mktemp); jar2=$(mktemp)
uid=$(curl -sf -c "$jar" -H 'content-type: application/json' -d '{}' $BASE/api/profile/start | sed -E 's/.*"user_id":"([^"]+)".*/\1/')
[ -n "$uid" ] || fail "profile start"
curl -sf -b "$jar" -H 'content-type: application/json' -d "{\"user_id\":\"$uid\",\"introduction\":\"Hi, I am Sam Example (sam@example.com). I study IT and know Python and SQL.\"}" $BASE/api/profile/extract-introduction >/dev/null || fail "deterministic extraction"
ok "session start and deterministic extraction"
curl -s -c "$jar2" -H 'content-type: application/json' -d '{}' $BASE/api/profile/start >/dev/null
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$jar2" $BASE/api/profile/$uid)
[ "$code" = 410 ] || fail "another browser read candidate $uid (HTTP $code)"; ok "another browser gets 410 for a foreign candidate ID"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" -H 'content-type: application/json' -d "{\"userId\":\"$uid\",\"file\":{\"filename\":\"a.png\",\"mimeType\":\"image/png\",\"data\":\"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==\"}}" $BASE/api/career/evidence/analyze)
[ "$code" = 503 ] || fail "AI kill switch (HTTP $code)"; ok "AI kill switch returns 503 without a provider call"
head -c 13000000 /dev/zero | tr '\0' 'a' | sed 's/^/{"x":"/;s/$/"}/' > "$jar.big"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" -H 'content-type: application/json' --data-binary @"$jar.big" $BASE/api/profile/start)
[ "$code" = 413 ] || fail "oversized body (HTTP $code)"; ok "oversized request rejected with 413"
rm -f "$jar" "$jar2" "$jar.big"
docker logs "$CID" 2>&1 | grep -q "sam@example.com\|Sam Example" && fail "candidate content found in logs"; ok "no candidate content in logs"
docker compose -p $PROJECT down -v >/dev/null

echo "== Save release archive"
docker save "careeros:$TAG" | gzip -1 > "$REL/careeros-$TAG.tar.gz"
(cd "$REL" && shasum -a 256 "careeros-$TAG.tar.gz" > "careeros-$TAG.tar.gz.sha256")
printf '{"tag":"%s","revision":"%s","image_id":"%s","base_path":"%s","verified_at":"%s"}\n' "$TAG" "$REV" "$IMAGE_ID" "$BP" "$(date -u +%FT%TZ)" > "$REL/careeros-$TAG.json"
echo "Release careeros:$TAG  image $IMAGE_ID  sha256 $(cut -d' ' -f1 "$REL/careeros-$TAG.tar.gz.sha256")"
