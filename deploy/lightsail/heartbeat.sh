#!/usr/bin/env bash
# Manage the watchdog's heartbeat URL (CAREEROS_HEARTBEAT_URL in /opt/careeros/.env) without
# ever printing it, putting it in argv, shell history or logs. Run ON THE INSTANCE, in your own
# terminal (it needs a TTY for the hidden prompt):
#   ssh -t -i ~/.ssh/careeros-lightsail ubuntu@<IP> /opt/careeros/heartbeat.sh set
#   /opt/careeros/heartbeat.sh status       # configured or not (never shows the URL)
#   /opt/careeros/heartbeat.sh test-fail    # one deliberate /fail signal; the website is untouched
#   /opt/careeros/heartbeat.sh success      # one success signal (the watchdog also sends one every 5 min when OK)
set -euo pipefail
DIR=${CAREEROS_DIR:-/opt/careeros}; ENV=$DIR/.env; KEY=CAREEROS_HEARTBEAT_URL
cd "$DIR"
url() { grep -E "^$KEY=" "$ENV" | tail -1 | cut -d= -f2-; }
signal() {  # signal <suffix> <message>
  local u; u=$(url); [ -n "$u" ] || { echo "Heartbeat URL not configured (run: $0 set)." >&2; exit 1; }
  if printf 'url = "%s%s"\n' "${u%/}" "$1" | curl -fsS --max-time 10 --retry 2 -o /dev/null --data-raw "$2" -K - 2>/dev/null; then
    echo "Sent ${1:-success} signal: accepted by the monitoring service (HTTP 2xx)."
    logger -t careeros-healthwatch -- "HEARTBEAT manual ${1:-success} signal sent: $2"
  else
    echo "The monitoring service did not accept the ${1:-success} signal (check the URL with: $0 set)." >&2; exit 1
  fi
}
case "${1:-}" in
  set)
    [ -t 0 ] || { echo "Needs an interactive terminal: ssh -t ... $0 set" >&2; exit 2; }
    IFS= read -r -s -p "Paste the Healthchecks.io ping URL (input hidden), then Enter: " u; echo
    u=${u%$'\r'}
    case "$u" in https://hc-ping.com/?*) ;; *) echo "That doesn't look like https://hc-ping.com/...; nothing changed." >&2; exit 1 ;; esac
    case "$u" in *[[:space:]\"\\]*) echo "The URL contains spaces, quotes or backslashes; nothing changed." >&2; exit 1 ;; esac
    umask 077
    tmp=$(mktemp "$DIR/.env.XXXXXX")
    grep -vE "^$KEY=" "$ENV" > "$tmp" || true          # keep every other setting
    printf '%s=%s\n' "$KEY" "$u" >> "$tmp"
    chmod 600 "$tmp"; mv -f "$tmp" "$ENV"; unset u
    echo "Saved to $ENV (mode $(stat -c %a "$ENV"), $(grep -c '' "$ENV") lines, other settings kept)."
    echo "The watchdog will use it on its next run (every 5 minutes). No restart is needed." ;;
  status)
    if [ -n "$(url)" ]; then echo "Heartbeat URL: configured ($(stat -c %a "$ENV") $ENV)"; else echo "Heartbeat URL: not configured"; fi
    journalctl -t careeros-healthwatch -n 3 -o short-iso --no-pager | grep -E "HEARTBEAT|ALERT|OK |DEGRADED" || true ;;
  test-fail) signal /fail "CareerOS deliberate alert test at $(date -u +%FT%TZ): the website is NOT down" ;;
  success)   signal ""    "CareerOS manual success signal at $(date -u +%FT%TZ)" ;;
  *) echo "usage: $0 set|status|test-fail|success" >&2; exit 2 ;;
esac
