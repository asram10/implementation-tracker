#!/usr/bin/env sh
# Creates a self-signed certificate for internal use (valid 2 years).
# Better: ask IT for a certificate from the company's internal CA and save it as
# deploy/certs/tracker.crt and deploy/certs/tracker.key instead.
# Usage: ./deploy/make-cert.sh tracker.company.local [server-ip]
set -e
HOST="${1:?Usage: make-cert.sh <hostname> [ip]}"
IP="${2:-}"
DIR="$(dirname "$0")/certs"
SAN="DNS:${HOST}"
[ -n "$IP" ] && SAN="${SAN},IP:${IP}"
mkdir -p "$DIR"
openssl req -x509 -nodes -newkey rsa:2048 -days 730 \
  -keyout "$DIR/tracker.key" -out "$DIR/tracker.crt" \
  -subj "/CN=${HOST}" -addext "subjectAltName=${SAN}"
chmod 600 "$DIR/tracker.key"
echo "Created $DIR/tracker.crt and tracker.key for ${HOST}"
