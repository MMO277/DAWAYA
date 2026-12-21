#!/usr/bin/env bash
# Backup/restore drill for allowlisted PUBLIC config/docs only.
# Fetches text files from the public repo + live public endpoints, packs them
# with a SHA256 manifest, restores into a temp dir and verifies every hash.
# No secrets, no .env*, no Firestore/private data. Safe to run anywhere.
set -euo pipefail
REF="${1:-main}"
BASE="https://raw.githubusercontent.com/MMO277/DAWAYA/${REF}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/backup/files" "$WORK/restore"
paths=(
  firestore.rules storage.rules firebase.json
  public/_headers docs/OPERATIONS.md docs/CSP_ENFORCEMENT_DECISION.md
  docs/INCIDENT_RESPONSE.md docs/FIRESTORE_EXPORT_RUNBOOK.md
  .github/workflows/backup.yml .github/workflows/uptime.yml
)
for p in "${paths[@]}"; do
  mkdir -p "$WORK/backup/files/$(dirname "$p")"
  if ! curl -fsSL "$BASE/$p" -o "$WORK/backup/files/$p"; then
    echo "WARN: $p not present at ref $REF (skipped)" >&2
    rm -f "$WORK/backup/files/$p"
  fi
done
test -f "$WORK/backup/files/firestore.rules"
test -f "$WORK/backup/files/public/_headers"
# Live public endpoints (headers + robots) as config evidence.
curl -fsSI https://dawaya.online/ -o "$WORK/backup/files/live-headers.txt"
curl -fsSL https://dawaya.online/robots.txt -o "$WORK/backup/files/robots.txt"
# Refuse secret-shaped filenames, mirroring backup.yml.
if find "$WORK/backup/files" -type f | grep -E '(\.env[^/]*|\.(pem|key|p12|keystore|jks)|service-account[^/]*\.json|google-services\.json)$'; then
  echo "ERROR: secret-shaped file in drill backup" >&2; exit 1
fi
(cd "$WORK/backup/files" && find . -type f -print0 | sort -z | xargs -0 sha256sum > ../SHA256SUMS.txt)
tar -czf "$WORK/backup.tar.gz" -C "$WORK/backup" files SHA256SUMS.txt
sha256sum "$WORK/backup.tar.gz"
# Restore drill: unpack to a fresh dir and verify all hashes.
tar -xzf "$WORK/backup.tar.gz" -C "$WORK/restore"
(cd "$WORK/restore/files" && sha256sum -c ../SHA256SUMS.txt)
echo "DRILL OK: $(wc -l < "$WORK/backup/SHA256SUMS.txt") files restored and hash-verified (ref=$REF)"
