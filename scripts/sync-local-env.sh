#!/usr/bin/env bash
set -euo pipefail
command -v supabase >/dev/null || { echo "Install Supabase CLI first." >&2; exit 1; }
eval "$(supabase status -o env)"
: "${API_URL:?API_URL missing; run supabase start first}"
: "${ANON_KEY:?ANON_KEY missing; run supabase start first}"
: "${SERVICE_ROLE_KEY:?SERVICE_ROLE_KEY missing; run supabase start first}"
cat > .env <<ENV
SUPABASE_URL=${API_URL}
SUPABASE_PUBLISHABLE_KEY=${ANON_KEY}
SUPABASE_SERVICE_ROLE_KEY=${SERVICE_ROLE_KEY}
VITE_SUPABASE_URL=${API_URL}
VITE_SUPABASE_PUBLISHABLE_KEY=${ANON_KEY}
ENV
chmod 600 .env
echo "Wrote local Supabase settings to .env"
