#!/usr/bin/env bash
# CareerOS watchdog on the shared host (cron, every 5 min):  journalctl -t careeros-healthwatch --since today
# Checks ONLY CareerOS: its container health and https://<ip>/careeros/api/ready with full certificate validation.
# It may restart the careeros container (at most 3 times in 6 h). It NEVER restarts Caddy or anything of TraceLens;
# TraceLens's own watchdog owns the edge. Optional CAREEROS_HEARTBEAT_URL in /opt/careeros/.env (Healthchecks.io).
set -uo pipefail
DIR=/opt/careeros; STATE=$DIR/.healthwatch-restarts; MAX=3; WINDOW_H=6
say() { logger -t careeros-healthwatch -- "$*"; }
cd "$DIR" || exit 2
SITE=$(grep -E '^TRACELENS_SITE_ADDRESS=' /opt/tracelens/.env 2>/dev/null | cut -d= -f2-)
HB=$(grep -E '^CAREEROS_HEARTBEAT_URL=' .env 2>/dev/null | cut -d= -f2-)
now=$(date +%s); touch "$STATE"
awk -v c=$(( now - WINDOW_H * 3600 )) '$1 >= c' "$STATE" > "$STATE.tmp"; mv "$STATE.tmp" "$STATE"; used=$(grep -c . "$STATE" || true)
cid=$(docker compose ps -q careeros 2>/dev/null)
health=$({ [ -n "$cid" ] && docker inspect -f '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$cid"; } 2>/dev/null || echo missing)
status=OK
if [ "$health" != running/healthy ] && [ "$health" != running/starting ]; then
  status=DEGRADED; sleep 60
  health=$({ cid=$(docker compose ps -q careeros); [ -n "$cid" ] && docker inspect -f '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$cid"; } 2>/dev/null || echo missing)
  if [ "$health" != running/healthy ] && [ ! -e "$DIR/.maintenance" ]; then
    if [ "$used" -lt "$MAX" ]; then say "RECOVER restarting careeros ($health)"; echo "$now" >> "$STATE"; docker compose up -d careeros >/dev/null 2>&1
    else say "ESCALATE careeros $health after $used restarts in ${WINDOW_H}h: not restarting"; fi
  fi
fi
code=$(curl -sS --max-time 15 --connect-to "$SITE:443:127.0.0.1:443" -o /dev/null -w '%{http_code}' "https://$SITE/careeros/api/ready" 2>/dev/null || echo 000)
[ "$code" = 200 ] || status=DEGRADED
summary="$status app=$health https=$code restarts_${WINDOW_H}h=$used/$MAX mem_avail_mb=$(free -m | awk '/Mem:/ {print $7}')"
say "$summary"
if [ -n "$HB" ]; then
  url=$HB; [ "$status" = OK ] || url=${HB%/}/fail
  printf 'url = "%s"\n' "$url" | curl -fsS --max-time 10 --retry 2 -o /dev/null --data-raw "$summary" -K - 2>/dev/null || say "ALERT heartbeat ping failed"
fi
[ "$status" = OK ]
