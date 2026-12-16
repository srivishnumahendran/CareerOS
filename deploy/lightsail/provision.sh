#!/usr/bin/env bash
# Create (or reuse) the CareerOS Lightsail resources in Sydney. Idempotent: re-running it
# reuses resources that already exist and never creates duplicates.
#   bash deploy/lightsail/provision.sh            # inventory + plan only (no changes)
#   bash deploy/lightsail/provision.sh --apply    # create/attach/configure (PAID: US$7/month + GST)
# Requires AWS CLI v2 signed in (`aws login`). Prints no credentials.
set -euo pipefail

REGION=ap-southeast-2
AZ=ap-southeast-2a
INSTANCE=careeros-1
STATIC_IP=careeros-ip
KEY_NAME=careeros-admin
KEY_FILE=$HOME/.ssh/careeros-lightsail
APPLY=${1:-}
# Scoped IAM operator profile shared with TraceLens (Lightsail in ap-southeast-2 only); never root.
export AWS_PROFILE=${AWS_PROFILE:-tracelens-operator}   # scoped IAM user, never root
export PATH="$PATH:$HOME/aws-cli"
cd "$(dirname "$0")"
L() { aws lightsail --region "$REGION" "$@"; }

echo "== Identity"
aws sts get-caller-identity --query '{account:Account, arn:Arn}' --output table

echo "== Existing Lightsail resources in $REGION"
L get-instances --query 'instances[].{name:name,state:state.name,bundle:bundleId,ip:publicIpAddress}' --output table
L get-static-ips --query 'staticIps[].{name:name,ip:ipAddress,attachedTo:attachedTo}' --output table
L get-key-pairs --query 'keyPairs[].name' --output table

echo "== Bundle: Linux, 1 GB RAM, 2 vCPU, US\$7, public IPv4 (dual-stack)"
BUNDLE=$(L get-bundles --query "bundles[?isActive && price==\`7.0\` && ramSizeInGb==\`1.0\` && cpuCount==\`2\` && contains(supportedPlatforms,'LINUX_UNIX') && publicIpv4AddressCount==\`1\`].bundleId | [0]" --output text)
L get-bundles --query "bundles[?bundleId=='$BUNDLE'].{id:bundleId,price:price,ramGb:ramSizeInGb,cpus:cpuCount,diskGb:diskSizeInGb,transferGb:transferPerMonthInGb}" --output table
BLUEPRINT=$(L get-blueprints --query "blueprints[?isActive && platform=='LINUX_UNIX' && starts_with(blueprintId,'ubuntu_24_04')].blueprintId | [0]" --output text)
echo "Blueprint: $BLUEPRINT"
[ "$BUNDLE" != None ] && [ "$BLUEPRINT" != None ] || { echo "Bundle/blueprint not found" >&2; exit 1; }

ADMIN_IP=$(curl -s --max-time 10 https://checkip.amazonaws.com | tr -d '[:space:]')
echo "SSH will be allowed only from: $ADMIN_IP/32"

if [ "$APPLY" != --apply ]; then
  echo "Plan only. Re-run with --apply to create/reuse: instance $INSTANCE ($BUNDLE, $BLUEPRINT, $AZ),"
  echo "static IP $STATIC_IP, key pair $KEY_NAME, firewall 80/443 public + 22 from $ADMIN_IP/32."
  exit 0
fi

echo "== SSH key (private key stays on this Mac)"
# Lightsail imports only ssh-rsa public keys.
[ -f "$KEY_FILE" ] || ssh-keygen -q -t rsa -b 4096 -N '' -C careeros-admin -f "$KEY_FILE"
if ! L get-key-pair --key-pair-name "$KEY_NAME" >/dev/null 2>&1; then
  L import-key-pair --key-pair-name "$KEY_NAME" --public-key-base64 "file://$KEY_FILE.pub" --query 'operation.status' --output text
fi

echo "== Instance"
if ! L get-instance --instance-name "$INSTANCE" >/dev/null 2>&1; then
  L create-instances --instance-names "$INSTANCE" --availability-zone "$AZ" \
    --blueprint-id "$BLUEPRINT" --bundle-id "$BUNDLE" --key-pair-name "$KEY_NAME" \
    --ip-address-type dualstack --user-data file://setup-instance.sh \
    --tags key=project,value=careeros --query 'operations[0].status' --output text
fi
until [ "$(L get-instance-state --instance-name "$INSTANCE" --query 'state.name' --output text)" = running ]; do sleep 5; done
echo "running"

echo "== Static IP"
L get-static-ip --static-ip-name "$STATIC_IP" >/dev/null 2>&1 || L allocate-static-ip --static-ip-name "$STATIC_IP" --query 'operations[0].status' --output text
if [ "$(L get-static-ip --static-ip-name "$STATIC_IP" --query 'staticIp.attachedTo' --output text)" != "$INSTANCE" ]; then
  L attach-static-ip --static-ip-name "$STATIC_IP" --instance-name "$INSTANCE" --query 'operations[0].status' --output text
fi
IP=$(L get-static-ip --static-ip-name "$STATIC_IP" --query 'staticIp.ipAddress' --output text)

echo "== Firewall (replaces all rules): 80/443 public; 22 from $ADMIN_IP/32 + Lightsail browser SSH only"
L put-instance-public-ports --instance-name "$INSTANCE" --port-infos \
  "fromPort=80,toPort=80,protocol=tcp,cidrs=0.0.0.0/0,ipv6Cidrs=::/0" \
  "fromPort=443,toPort=443,protocol=tcp,cidrs=0.0.0.0/0,ipv6Cidrs=::/0" \
  "fromPort=22,toPort=22,protocol=tcp,cidrs=$ADMIN_IP/32,cidrListAliases=lightsail-connect" \
  --query 'operation.status' --output text
L get-instance-port-states --instance-name "$INSTANCE" --output table

echo "== Done. Static IP: $IP"
echo "Next: ssh -i $KEY_FILE ubuntu@$IP 'cloud-init status --wait && docker compose version'"
echo "      bash deploy/lightsail/ship-image.sh $IP"
