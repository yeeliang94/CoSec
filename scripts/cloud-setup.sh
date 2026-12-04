#!/bin/bash
# Prepares a Claude Code cloud session so tests and the dev server work straight away:
# installs dependencies, creates a private .env and the local database, and fills it with
# sample data. Runs from the SessionStart hook in .claude/settings.json. On a normal
# computer it does nothing, because start.sh / start.bat already do this job there.
set -euo pipefail

[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/..}"

# The app needs Node 24 (see .nvmrc). Switch to it when the machine has nvm.
if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  set +u
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  nvm install >/dev/null && nvm use >/dev/null
  set -u
  # Keep Node 24 for the rest of the session, not only for this script.
  [ -n "${CLAUDE_ENV_FILE:-}" ] && echo "export PATH=\"$(dirname "$(command -v node)"):\$PATH\"" >>"$CLAUDE_ENV_FILE"
fi
if [ "$(node -p 'process.versions.node.split(".")[0]')" != "24" ]; then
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
