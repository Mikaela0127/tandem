#!/usr/bin/env bash
# Builds the Android release APKs and signs them with the maintainer's release key.
#
# Gradle signs release builds with React Native's public debug key
# (android/app/build.gradle); that key never signs anything published. This script
# re-signs each APK with the release key using apksigner, then checks that each APK
# has exactly one signer and that its certificate is the pinned release certificate.
# Only APKs that pass are moved into dist/.
#
# The keystore password is read from the macOS Keychain after the Gradle build has
# finished and is handed to apksigner on stdin: it is never written to a file, an
# environment variable or a command line, and Gradle never sees it.
#
# Per-machine settings live in scripts/local.env (gitignored); copy
# scripts/local.env.example and fill it in. Run from anywhere:
#   scripts/build-release-apk.sh [--allow-dirty]
# A release is built from a committed tree; --allow-dirty skips that check for a
# trial build that will not be published.

set -euo pipefail
set +x

root="$(cd "$(dirname "$0")/.." && pwd)"
allow_dirty=0
for arg in "$@"; do
  case "$arg" in
    --allow-dirty) allow_dirty=1 ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done

env_file="$root/scripts/local.env"
if [[ ! -f "$env_file" ]]; then
  echo "Missing scripts/local.env: copy scripts/local.env.example and fill it in." >&2
  exit 1
fi
# shellcheck source=/dev/null
source "$env_file"
# Whatever local.env did, nothing below is traced and allexport is off. set +a does not
# clear an export attribute a variable already has; see the unset before signing.
set +ax

for name in KEYSTORE KEY_ALIAS KEYCHAIN_SERVICE RELEASE_CERT_SHA256 ANDROID_HOME JAVA_HOME BUILD_TOOLS_VERSION; do
  if [[ -z "${!name:-}" ]]; then
    echo "scripts/local.env does not set $name." >&2
    exit 1
  fi
done
export ANDROID_HOME JAVA_HOME
if [[ -n "${GRADLE_USER_HOME:-}" ]]; then export GRADLE_USER_HOME; fi
if [[ ! -f "$KEYSTORE" ]]; then
  echo "Keystore not found at the path in scripts/local.env. Restore it from your backup; do not create a new one." >&2
  exit 1
fi
apksigner="$ANDROID_HOME/build-tools/$BUILD_TOOLS_VERSION/apksigner"
if [[ ! -x "$apksigner" ]]; then
  echo "apksigner not found in build-tools $BUILD_TOOLS_VERSION." >&2
  exit 1
fi
want="$(printf '%s' "$RELEASE_CERT_SHA256" | tr -d ': ' | tr '[:upper:]' '[:lower:]')"
if [[ ! "$want" =~ ^[0-9a-f]{64}$ ]]; then
  echo "RELEASE_CERT_SHA256 in scripts/local.env is not a SHA-256 fingerprint." >&2
  exit 1
fi
if [[ "$allow_dirty" -eq 0 ]]; then
  changes="$(git -C "$root" status --porcelain)"
  if [[ -n "$changes" ]]; then
    echo "The working tree has uncommitted changes. Commit first, or pass --allow-dirty for a trial build." >&2
    exit 1
  fi
fi

# APKs from an earlier run must never pass for this one's, even if this run fails.
out_dir="$root/dist"
rm -f "$out_dir"/*.apk
apk_dir="$root/android/app/build/outputs/apk/release"
rm -rf "$apk_dir"
(cd "$root/android" && ./gradlew --console=plain assembleRelease)

shopt -s nullglob
apks=("$apk_dir"/*-release.apk)
if [[ ${#apks[@]} -eq 0 ]]; then
  echo "Gradle produced no release APK." >&2
  exit 1
fi

work="$(mktemp -d)"
# A caller or local.env may have exported a variable named pass; an assignment keeps
# that attribute and child processes (basename, apksigner's java) would see the
# password. unset drops it, so the assignment below makes a plain shell variable.
unset pass
trap 'unset pass; rm -rf "$work"' EXIT
mkdir -p "$out_dir"

# Unexported; read once, after the build, and removed as soon as signing is done.
pass="$(security find-generic-password -a "$USER" -s "$KEYCHAIN_SERVICE" -w)"
for apk in "${apks[@]}"; do
  printf '%s\n' "$pass" |
    "$apksigner" sign --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" --ks-pass stdin \
      --out "$work/$(basename "$apk")" "$apk"
done
unset pass

status=0
for apk in "${apks[@]}"; do
  name="$(basename "$apk")"
  if ! certs="$("$apksigner" verify --print-certs "$work/$name")"; then
    echo "Verification failed, not published: $name" >&2
    status=1
    continue
  fi
  signers="$(printf '%s\n' "$certs" | grep -c '^Signer #[0-9]* certificate SHA-256 digest:' || true)"
  got="$(printf '%s\n' "$certs" | awk -F': ' '/^Signer #1 certificate SHA-256 digest:/ { print $2; exit }' | tr -d ': ' | tr '[:upper:]' '[:lower:]')"
  if [[ "$signers" != "1" || "$got" != "$want" ]]; then
    echo "Not signed by the release certificate alone, not published: $name" >&2
    status=1
    continue
  fi
  mv "$work/$name" "$out_dir/$name"
  echo "Signed with the release key: dist/$name"
done
exit "$status"
