#!/bin/bash
# Prepares a Claude Code cloud session so tests and the dev server work straight away:
# installs dependencies, creates a private .env and the local database, and fills it with
# sample data. Runs from the SessionStart hook in .claude/settings.json. On a normal
# computer it does nothing, because start.sh / start.bat already do this job there.
set -euo pipefail

[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/..}"

# The app needs Node 24 (see .nvmrc). Cloud machines come with another version and no version
# manager, so fetch the official Node 24 build from nodejs.org, check it against the published
# checksum, and put it first on PATH for this script and the rest of the session.
major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo none; }
if [ "$(major)" != "24" ]; then
  node_dir="$HOME/.cache/cosec-node24"
  if [ ! -x "$node_dir/bin/npm" ]; then
    case "$(uname -m)" in
      x86_64) arch=x64 ;;
      aarch64 | arm64) arch=arm64 ;;
      *) echo "No Node 24 build for this CPU ($(uname -m)). Setup stopped." >&2 && exit 1 ;;
    esac
    os=$(uname -s | tr '[:upper:]' '[:lower:]')
    base=https://nodejs.org/dist/latest-v24.x
    line=$(curl -fsSL "$base/SHASUMS256.txt" | grep -E " node-v24\.[0-9.]+-$os-$arch\.tar\.gz$") ||
      { echo "No Node 24 build listed for $os-$arch. Setup stopped." >&2 && exit 1; }
    file=${line##* }
    version=${file#node-}
    version=${version%%-*}
    tarball=$(mktemp)
    trap 'rm -f "$tarball"' EXIT
    echo "Installing $file"
    # From the fixed version folder, so a release landing mid-download cannot break the link.
    curl -fsSL "https://nodejs.org/dist/$version/$file" -o "$tarball"
    if command -v sha256sum >/dev/null; then sum=$(sha256sum "$tarball"); else sum=$(shasum -a 256 "$tarball"); fi
    if [ "${sum%% *}" != "${line%% *}" ]; then
      echo "The Node 24 download failed its checksum. Setup stopped." >&2 && exit 1
    fi
    # Unpack beside the final folder and move it in whole, so an interrupted unpack is never reused.
    rm -rf "$node_dir" "$node_dir.tmp"
    mkdir -p "$node_dir.tmp"
    tar -xzf "$tarball" -C "$node_dir.tmp" --strip-components=1
    mv "$node_dir.tmp" "$node_dir"
  fi
  export PATH="$node_dir/bin:$PATH"
  [ -n "${CLAUDE_ENV_FILE:-}" ] && echo "export PATH=\"$node_dir/bin:\$PATH\"" >>"$CLAUDE_ENV_FILE"
fi
if [ "$(major)" != "24" ]; then
  echo "CoSec needs Node 24, but this machine has $(node -v). Setup stopped." >&2
  exit 1
fi
# Same guard as start.mjs: stop Node's server-side localStorage warning during setup.
export NODE_OPTIONS="${NODE_OPTIONS:-} --no-experimental-webstorage"

# Reinstall only when package-lock.json changed since the last install.
if [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  npm ci --no-audit --no-fund
fi

# A cloud session starts without .env (it is never committed). This creates one with a
# fresh random secret, plus an empty database.
[ -f .env ] || npm run db:provision

npm run db:migrate
npx tsx scripts/migrate-members.ts
npm run db:seed
npx tsx scripts/seed-resolution-samples.ts

echo "CoSec is ready. Start it with: npm run dev"
