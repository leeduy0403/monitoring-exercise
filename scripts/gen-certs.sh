#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PASS="${KEYSTORE_PASSWORD:-changeit}"

mkdir -p "$ROOT/lb/certs" "$ROOT/frontend/certs"

gen_pem() { # $1=dir $2=name $3=CN $4=SAN
  if [[ -f "$1/$2.crt" ]]; then echo "exists: $1/$2.crt"; return; fi
  openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
    -keyout "$1/$2.key" -out "$1/$2.crt" -subj "/CN=$3" \
    -addext "subjectAltName=$4"
  echo "created: $1/$2.crt"
}

gen_pem "$ROOT/lb/certs"       lb       localhost "DNS:localhost,IP:127.0.0.1"
gen_pem "$ROOT/frontend/certs" frontend frontend  "DNS:frontend,DNS:localhost"

if [[ ! -f "$ROOT/backend/keystore.p12" ]]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
    -keyout /tmp/node.key -out /tmp/node.crt -subj "/CN=node" \
    -addext "subjectAltName=DNS:node1,DNS:node2,DNS:node3,DNS:localhost"
  openssl pkcs12 -export -in /tmp/node.crt -inkey /tmp/node.key \
    -name node -out "$ROOT/backend/keystore.p12" -passout "pass:$PASS"
  rm -f /tmp/node.key /tmp/node.crt
  echo "created: backend/keystore.p12"
else
  echo "exists: backend/keystore.p12"
fi
echo "certs ready"
