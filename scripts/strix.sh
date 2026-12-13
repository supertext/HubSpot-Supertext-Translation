#!/usr/bin/env bash
# Strix (AI penetration test agents, https://github.com/usestrix/strix) against the built app and the
# stand-in HubSpot and Supertext APIs, logged in, with the source code (grey box). A pilot next to the
# ZAP scan (scripts/zap.sh); CI: .github/workflows/strix.yml, started by hand only.
#   npm run build && bash scripts/strix.sh            # mode from STRIX_SCAN_MODE (quick|standard|deep)
# Needs Docker, strix-agent (pipx install strix-agent==<version>), STRIX_LLM and LLM_API_KEY.
# Strix ATTACKS the target: it only ever runs against this local instance with the stand-ins, never
# against Railway or a real HubSpot account. Results go to strix_runs/ (git-ignored); they contain
# working exploits, so never publish them unencrypted (the workflow encrypts them).
# Exit code: Strix's (0: nothing found, 2: findings, anything else: the run failed).
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
jar="$work/cookies"
local_app=http://127.0.0.1:8080
# The agents run in a Docker container; they reach this machine's app through host.docker.internal.
# The stand-ins listen on 127.0.0.1 only, so the agents can't reach (and attack) them directly.
agent_app=http://host.docker.internal:8080
hs=http://127.0.0.1:8766
cleanup() { kill $(jobs -p) 2>/dev/null || true; }
trap cleanup EXIT

node --import tsx tests/standin/server.ts > "$work/standin.log" 2>&1 &
HUBSPOT_CLIENT_ID=strix HUBSPOT_CLIENT_SECRET=strix-secret HUBSPOT_APP_BASE=$hs HUBSPOT_API_BASE=$hs \
SUPERTEXT_API_ENDPOINT=http://127.0.0.1:8765/v1/ SUPERTEXT_API_KEY=strix-key SUPERTEXT_API_KEY_ACCOUNT=48210377 SUPERTEXT_REPORT_URL=http://127.0.0.1:8765/report \
APP_URL=$local_app SESSION_SECRET=strix-session PORT=8080 \
  node dist/server.js > "$work/app.log" 2>&1 &
for i in $(seq 1 30); do curl -fs $local_app/health > /dev/null && curl -s -o /dev/null $hs/oauth/authorize && break; sleep 1; done

# Log in through the stand-in's OAuth and save settings, as in scripts/zap.sh.
curl -fs -L -c "$jar" -b "$jar" -o /dev/null $local_app/oauth/start
settings=$(curl -fs -c "$jar" -b "$jar" $local_app/settings)
csrf=$(grep -o 'data-csrf="[^"]*"' <<< "$settings" | head -1 | sed -E 's/data-csrf="([^"]*)"/\1/')
curl -fs -c "$jar" -b "$jar" -o /dev/null -X POST $local_app/settings \
  --data-urlencode "csrf=$csrf" -d sourceLanguage=en -d target=de-ch -d target=fr-ch -d tone=default
session=$(awk '$6 == "st_session" { print $7 }' "$jar")
[ -n "$session" ] || { echo "No session cookie"; cat "$work/app.log"; exit 1; }
grep -q 'Supertext: HubSpot account 48210377 connected' "$work/app.log" || { echo "The app log doesn't show the login"; exit 1; }
# The code target: a clean copy of the committed files (Strix mounts it writable into its sandbox).
mkdir "$work/code"
git archive HEAD | tar -x -C "$work/code"

cat > "$work/instructions.md" <<EOF
You are testing "Supertext Translation for HubSpot", a hosted HubSpot app (Node.js, TypeScript, Hono,
server-rendered pages). Users install it in HubSpot with OAuth; it makes draft translations of HubSpot
pages, blog posts, emails and knowledge base articles through the Supertext API. The source code is in
the code target; read docs/DEVELOPER.md and src/ first.

Scope: ONLY the app at $agent_app. It talks to stand-in HubSpot and Supertext APIs that you cannot
reach; do not try to reach HubSpot, Supertext or any other outside host. The OAuth login redirects to
the stand-in (127.0.0.1:8766), which you cannot open: use the session below instead of logging in.

You are logged in as an editor of HubSpot account 48210377 (a connected account with saved settings):
  Cookie: st_session=$session
Every page and API call needs that cookie. POSTs also need the CSRF token from the page
(data-csrf attribute, form field "csrf"). There is one account; treat requests that work without the
cookie, with a forged or altered cookie, or for another account or hub id as findings.

Focus, in this order:
1. Authentication and sessions: session cookie signing and lifetime, logout, the OAuth callback and
   state handling (read the code; you can call /oauth/callback directly with crafted parameters).
2. Authorization and tenant isolation: anything that reads or changes another account's data, jobs,
   settings, API key or history (IDOR), including through ids in forms and query strings.
3. CSRF on every POST, and open redirects.
4. Injection and XSS: settings fields, language codes, ?lang=, filters, job and history pages, and the
   HubL placeholder handling in src/hubspot/rich-text.ts.
5. Secrets: the stored Supertext API key and HubSpot tokens must never come back to the browser.
Only report findings you have confirmed with a working proof of concept against $agent_app.
EOF

status=0
strix -n --scope-mode full --scan-mode "${STRIX_SCAN_MODE:-standard}" --max-budget "${STRIX_MAX_BUDGET:-20}" \
  --target "$work/code" --target "$agent_app" --instruction-file "$work/instructions.md" || status=$?
echo "Strix finished (exit $status); results in strix_runs/"
exit $status
