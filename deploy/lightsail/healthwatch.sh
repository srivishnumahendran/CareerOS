#!/usr/bin/env bash
# CareerOS host watchdog, run every 5 minutes by /etc/cron.d/careeros-healthwatch.
#   journalctl -t careeros-healthwatch --since today
#
# It checks two layers separately and only acts on the one that failed:
#   APP   Docker health of the careeros container (= /api/ready inside the container, no TLS).
#         Unhealthy or stopped -> restart the app container, at most MAX_RESTARTS times per
#         RESTART_WINDOW_H hours. After that it stops restarting and logs ESCALATE.
#   EDGE  Caddy running, then public HTTPS with full certificate verification, connecting to
#         127.0.0.1 but validating the certificate for the public IP. A TLS, certificate or
#         proxy failure NEVER restarts the app: restarting cannot fix it and would only cause
#         outages. Caddy is restarted only if its container is not running (same budget).
#         Certificate expiry under 48 h is logged as a renewal failure (Caddy renews ~3 days
#         before expiry), with an ACME reachability probe to tell a network problem from a
#         CA-side problem.
#   ALERT Optional: if CAREEROS_HEARTBEAT_URL is set in .env (a Healthchecks.io-style ping URL),
#         an OK run pings it and any other result pings <url>/fail with the summary line. The
#         service emails a person on /fail, and also when pings stop (host or cron down).
#         The journal alone notifies nobody.
# Exit status: 0 OK, 1 degraded (logged), 2 misconfigured.
set -uo pipefail

DIR=${CAREEROS_DIR:-/opt/careeros}
STATE=${CAREEROS_HEALTHWATCH_STATE:-$DIR/.healthwatch-restarts}
MAX_RESTARTS=${MAX_RESTARTS:-3}
RESTART_WINDOW_H=${RESTART_WINDOW_H:-6}
CERT_WARN_H=${CERT_WARN_H:-48}
ACME_DIRECTORY=${ACME_DIRECTORY:-https://acme-v02.api.letsencrypt.org/directory}
CONFIRM_S=${CONFIRM_S:-60}   # a container must still be down after this long before it is restarted

say() { logger -t careeros-healthwatch -- "$*"; }
cd "$DIR" 2>/dev/null || { say "CONFIG cannot cd to $DIR"; exit 2; }
SITE=$(grep -E '^CAREEROS_SITE_ADDRESS=' .env 2>/dev/null | cut -d= -f2-)
[ -n "$SITE" ] || { say "CONFIG CAREEROS_SITE_ADDRESS missing in $DIR/.env"; exit 2; }
HEARTBEAT_URL=$(grep -E '^CAREEROS_HEARTBEAT_URL=' .env 2>/dev/null | cut -d= -f2-)
now=$(date +%s)

# Restart budget: one timestamp per restart; entries older than the window are forgotten.
touch "$STATE"
recent=$(awk -v cutoff=$(( now - RESTART_WINDOW_H * 3600 )) '$1 >= cutoff' "$STATE")
printf '%s\n' "$recent" | sed '/^$/d' > "$STATE"
used=$(grep -c . "$STATE" || true)

service_state() {  # service_state <service>: status/health, or "missing"
  local cid; cid=$(docker compose ps -q "$1" 2>/dev/null)
  { [ -n "$cid" ] && docker inspect -f '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null; } || echo missing
}
bounded_restart() {  # bounded_restart <service> <reason>
  # A manual `docker compose restart/up` briefly removes or stops containers. Skip while an operator
  # holds the maintenance flag, and re-check after CONFIRM_S so a transient state never spends budget.
  if [ -e "$DIR/.maintenance" ]; then say "MAINTENANCE flag present: not restarting $1 ($2)"; return 1; fi
  sleep "$CONFIRM_S"
  case "$(service_state "$1")" in
    running/healthy|running/none|running/starting) say "TRANSIENT $1 $2 recovered within ${CONFIRM_S}s; no restart"; return 0 ;;
  esac
  if [ "$used" -ge "$MAX_RESTARTS" ]; then
    say "ESCALATE $1 $2, but $used restarts in the last ${RESTART_WINDOW_H}h: NOT restarting. Investigate: docker compose logs --tail 200 $1"
    return 1
  fi
  say "RECOVER restarting $1 ($2); restart $(( used + 1 ))/$MAX_RESTARTS in ${RESTART_WINDOW_H}h"
  echo "$now $1" >> "$STATE"; used=$(( used + 1 ))
  docker compose restart "$1" >/dev/null 2>&1 || docker compose up -d "$1" >/dev/null 2>&1
}

status=OK

# ---- APP layer (independent of TLS) ----
app_health=$(service_state careeros)
case "$app_health" in
  running/healthy) ;;
  running/starting) status=DEGRADED; say "APP starting; no action" ;;
  *) status=DEGRADED; bounded_restart careeros "app health $app_health" ;;
esac

# ---- EDGE layer: proxy, TLS, certificate ----
caddy_state=$(service_state caddy); caddy_state=${caddy_state%%/*}
edge=unknown
if [ "$caddy_state" != running ]; then
  status=DEGRADED; edge="proxy-$caddy_state"
  bounded_restart caddy "proxy container $caddy_state"
else
  code=$(curl -sS --max-time 15 --connect-to "$SITE:443:127.0.0.1:443" -o /dev/null -w '%{http_code}' "https://$SITE/api/ready" 2>/dev/null)
  rc=$?
  case $rc in
    0)  if [ "$code" = 200 ]; then edge=ok
        elif [ "$app_health" = running/healthy ]; then edge="proxy-http-$code"; status=DEGRADED; say "EDGE proxy returned HTTP $code although the app is healthy: docker compose logs --tail 100 caddy"
        else edge="app-http-$code"; fi ;;
    35|51|53|54|58|59|60|64|66|77|80|82|83|90|91)
        edge="tls-curl-$rc"; status=DEGRADED
        say "TLS certificate/handshake failure (curl exit $rc). App not restarted. Check: docker compose logs --tail 200 caddy | grep -i -E 'certificate|acme|tls'" ;;
    7)  edge=proxy-refused; status=DEGRADED; say "EDGE connection to 127.0.0.1:443 refused although Caddy is running: docker compose logs caddy" ;;
    28) edge="timeout"; status=DEGRADED; say "EDGE HTTPS readiness timed out (app health: $app_health)" ;;
    *)  edge="curl-$rc"; status=DEGRADED; say "EDGE HTTPS check failed (curl exit $rc)" ;;
  esac
fi

cert_left_h=unknown
cert_end=$(echo | timeout 10 openssl s_client -connect 127.0.0.1:443 -noservername 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
if [ -n "$cert_end" ]; then
  cert_left_h=$(( ( $(date -d "$cert_end" +%s) - now ) / 3600 ))
  if [ "$cert_left_h" -lt "$CERT_WARN_H" ]; then
    status=DEGRADED
    if curl -sS --max-time 10 -o /dev/null "$ACME_DIRECTORY" 2>/dev/null; then acme=reachable; else acme=UNREACHABLE; fi
    say "CERT expires in ${cert_left_h}h: renewal is failing (Let's Encrypt API $acme from this host). App not restarted. Check: docker compose logs caddy | grep -i -E 'renew|acme|error'"
  fi
fi

disk=$(df --output=pcent / | tail -1 | tr -dc '0-9')
[ "${disk:-0}" -ge 85 ] && { status=DEGRADED; say "DISK ${disk}% used: docker image prune -a --filter until=168h"; }

summary="$status app=$app_health edge=$edge cert_hours_left=$cert_left_h restarts_${RESTART_WINDOW_H}h=$used/$MAX_RESTARTS disk=${disk}% mem_avail_mb=$(free -m | awk '/Mem:/ {print $7}') load=$(cut -d' ' -f1-3 /proc/loadavg)"
say "$summary"

if [ -n "$HEARTBEAT_URL" ]; then
  if [ "$status" = OK ]; then hb_url=$HEARTBEAT_URL; else hb_url=${HEARTBEAT_URL%/}/fail; fi
  # The URL is a secret: pass it to curl on stdin (-K -), never on the command line, and never log it.
  if printf 'url = "%s"\n' "$hb_url" | curl -fsS --max-time 10 --retry 2 -o /dev/null --data-raw "$summary" -K - 2>/dev/null; then
    say "HEARTBEAT sent $( [ "$status" = OK ] && echo success || echo fail ) signal"
  else
    say "ALERT heartbeat ping failed (the monitoring service will alert when pings stop)"
  fi
fi
[ "$status" = OK ]
