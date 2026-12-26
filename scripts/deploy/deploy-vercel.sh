#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════════
# Vitae Forge — Vercel Deployment Script
#
# Deploys the full application (FastAPI + React SPA) to Vercel as a single
# Vercel Function. The React frontend is built into the function bundle by
# the build script in pyproject.toml, and the FastAPI app serves both the
# API and the SPA.
#
# Usage:
#   ./scripts/deploy/deploy-vercel.sh              Production deployment
#   ./scripts/deploy/deploy-vercel.sh --preview    Preview deployment
#   ./scripts/deploy/deploy-vercel.sh --skip-env   Skip environment variable sync
#   ./scripts/deploy/deploy-vercel.sh --env-file <path>   Use another .env file
#
# Any additional arguments are passed through to `vercel deploy`
# (for example --no-wait).
#
# Environment:
#   VERCEL_TOKEN         Optional Vercel API token (used for CI; otherwise the
#                        CLI's existing login is used).
#   VERCEL_PROJECT_NAME  Optional project name (deployed with --project,
#                        created if missing). Otherwise the CLI links/creates
#                        a project from the folder name.
#   Pass --scope <team>  when your account belongs to multiple teams.
#
# See docs/VERCEL_DEPLOYMENT.md for setup details and platform limitations.
# ═══════════════════════════════════════════════════════════════════════════════

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$REPO_ROOT"

MIN_CLI_VERSION="48.1.8"
DEPLOY_ENV="production"          # "production" or "" (preview)
SYNC_ENV=true
ENV_FILE="$REPO_ROOT/.env"
EXTRA_ARGS=()

# ── Colour helpers (same style as run.sh) ─────────────────────────────────────
if [ -t 1 ] && command -v tput &>/dev/null && tput colors &>/dev/null; then
    C_RESET="$(tput sgr0)"; C_RED="$(tput setaf 1)"; C_GREEN="$(tput setaf 2)"
    C_YELLOW="$(tput setaf 3)"; C_CYAN="$(tput setaf 6)"; C_BOLD="$(tput bold)"
else
    C_RESET=""; C_RED=""; C_GREEN=""; C_YELLOW=""; C_CYAN=""; C_BOLD=""
fi
info()    { echo "${C_CYAN}${C_BOLD}ℹ  $*${C_RESET}"; }
success() { echo "${C_GREEN}✅ $*${C_RESET}"; }
warn()    { echo "${C_YELLOW}⚠  $*${C_RESET}"; }
error()   { echo "${C_RED}❌ $*${C_RESET}" >&2; }
fatal()   { error "$*"; exit 1; }
step()    { echo "${C_BOLD}── $*${C_RESET}"; }

usage() {
    awk 'NR < 3 { next } /^set -euo pipefail/ { exit } /^# *═/ { next } { sub(/^# ?/, ""); print }' "${BASH_SOURCE[0]}"
    exit 0
}

# ── Arguments ──────────────────────────────────────────────────────────────────
while [ $# -gt 0 ]; do
    case "$1" in
        --preview)   DEPLOY_ENV=""; shift ;;
        --skip-env)  SYNC_ENV=false; shift ;;
        --env-file)  [ $# -ge 2 ] || fatal "--env-file requires a path"; ENV_FILE="$2"; shift 2 ;;
        -h|--help)   usage ;;
        *)           EXTRA_ARGS+=("$1"); shift ;;
    esac
done

TOKEN_ARGS=()
if [ -n "${VERCEL_TOKEN:-}" ]; then
    TOKEN_ARGS=(--token "$VERCEL_TOKEN")
fi

# ── Environment variable helpers ───────────────────────────────────────────────
# Read KEY=VALUE from the env file without sourcing it (values are never
# printed; surrounding quotes are stripped).
env_file_value() {
    local key="$1" line
    line="$(grep -E "^${key}=" "$ENV_FILE" 2>/dev/null | head -n1 || true)"
    line="${line#*=}"
    case "$line" in
        \"*\") line="${line#\"}"; line="${line%\"}" ;;
        \'*\') line="${line#\'}"; line="${line%\'}" ;;
    esac
    printf '%s' "$line"
}

# Variables the backend reads at runtime (see README and render.yaml).
REQUIRED_ENV_KEYS=(DATABASE_URL JWT_SECRET TEXCOMPILER_URL TEXCOMPILER_API_TOKEN AUTH_REQUIRED)
OPTIONAL_ENV_KEYS=(
    PASSCODE_ENABLED PASSCODE_HASH
    R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET_NAME R2_ENDPOINT_URL
)

# ═══════════════════════════════════════════════════════════════════════════════
step "Preflight checks"
# ═══════════════════════════════════════════════════════════════════════════════

for f in pyproject.toml requirements.txt backend/app.py frontend/package.json; do
    [ -f "$f" ] || fatal "Missing required file: $f (run this script from a Vitae Forge checkout)"
done

grep -qE '^entrypoint *= *"backend\.app:app"' pyproject.toml \
    || fatal 'pyproject.toml must declare: [tool.vercel] entrypoint = "backend.app:app"'
success "Repository layout OK (entrypoint backend.app:app declared)"

command -v vercel &>/dev/null \
    || fatal "Vercel CLI not found. Install it with:  npm install -g vercel  (requires >= $MIN_CLI_VERSION)"

CLI_VERSION="$(vercel --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -n1 || true)"
[ -n "$CLI_VERSION" ] || CLI_VERSION="0.0.0"
if [ "$(printf '%s\n' "$MIN_CLI_VERSION" "$CLI_VERSION" | sort -V | head -n1)" != "$MIN_CLI_VERSION" ]; then
    fatal "Vercel CLI $CLI_VERSION is too old (need >= $MIN_CLI_VERSION). Update with: npm install -g vercel"
fi
info "Vercel CLI $CLI_VERSION"

if ! vercel whoami ${TOKEN_ARGS[@]+"${TOKEN_ARGS[@]}"} &>/dev/null; then
    fatal "Not authenticated with Vercel. Run:  vercel login  (or set VERCEL_TOKEN for CI)"
fi
success "Authenticated with Vercel"

# ═══════════════════════════════════════════════════════════════════════════════
step "Environment variables"
# ═══════════════════════════════════════════════════════════════════════════════

if [ "$SYNC_ENV" = false ]; then
    info "Skipped (--skip-env)"
elif [ ! -f "$ENV_FILE" ]; then
    warn "Env file not found: $ENV_FILE — skipping sync."
    warn "Set required variables in the Vercel dashboard (Project → Settings → Environment Variables)."
else
    EXISTING_KEYS="$(vercel env ls production ${TOKEN_ARGS[@]+"${TOKEN_ARGS[@]}"} 2>/dev/null || true)"
    have_in_vercel() {
        printf '%s\n' "$EXISTING_KEYS" | grep -qE "^[[:space:]]*${1}([[:space:]]|$)"
    }

    # Queue key/value pairs first so auth handling below can reason about them.
    SYNC_KEYS=()
    SYNC_VALUES=()
    queue() { SYNC_KEYS+=("$1"); SYNC_VALUES+=("$2"); }

    for key in "${REQUIRED_ENV_KEYS[@]}" "${OPTIONAL_ENV_KEYS[@]}"; do
        [ "$key" = "AUTH_REQUIRED" ] && continue   # resolved below
        value="$(env_file_value "$key")"
        if [ -z "$value" ]; then
            case " ${REQUIRED_ENV_KEYS[*]} " in
                *" $key "*)
                    if [ "$key" = "JWT_SECRET" ]; then
                        :   # resolved (and generated if needed) in the auth block below
                    elif have_in_vercel "$key"; then
                        info "$key not in $ENV_FILE but already set in Vercel — skipping"
                    else
                        warn "$key is not set in $ENV_FILE — add it in the Vercel dashboard before the app can run"
                    fi ;;
            esac
            continue
        fi
        queue "$key" "$value"
    done

    # Authentication: match render.yaml (AUTH_REQUIRED=true) when possible.
    # The app refuses to start with AUTH_REQUIRED=true and no JWT_SECRET, so a
    # secret is generated when neither the env file nor Vercel has one.
    auth_value="$(env_file_value AUTH_REQUIRED)"
    jwt_value="$(env_file_value JWT_SECRET)"
    if [ -z "$jwt_value" ] && ! have_in_vercel JWT_SECRET \
        && { [ -z "$auth_value" ] || [ "$auth_value" = "true" ]; }; then
        if command -v openssl &>/dev/null; then
            jwt_value="$(openssl rand -hex 32)"
        elif command -v python3 &>/dev/null; then
            jwt_value="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
        fi
        if [ -n "$jwt_value" ]; then
            queue JWT_SECRET "$jwt_value"
            info "JWT_SECRET not configured — generated a random secret for Vercel (copy it from the dashboard if another deployment needs it)"
        fi
    fi
    if [ -z "$auth_value" ]; then
        if [ -n "$jwt_value" ] || have_in_vercel JWT_SECRET; then
            auth_value="true"
            info "AUTH_REQUIRED not set — defaulting to true (same as render.yaml)"
        else
            warn "Authentication not enabled: set JWT_SECRET and AUTH_REQUIRED=true in the Vercel dashboard"
        fi
    elif [ "$auth_value" = "true" ] && [ -z "$jwt_value" ] && ! have_in_vercel JWT_SECRET; then
        warn "AUTH_REQUIRED=true but JWT_SECRET is missing — the app will refuse to start. Set JWT_SECRET in the Vercel dashboard."
    fi
    [ -n "$auth_value" ] && queue AUTH_REQUIRED "$auth_value"

    if [ ${#SYNC_KEYS[@]} -gt 0 ]; then
        for i in "${!SYNC_KEYS[@]}"; do
            key="${SYNC_KEYS[$i]}"
            value="${SYNC_VALUES[$i]}"
            if have_in_vercel "$key"; then
                info "$key already set in Vercel — skipping"
                continue
            fi
            # Feed the value on stdin so it is never echoed or logged.
            if printf '%s' "$value" | vercel env add "$key" production ${TOKEN_ARGS[@]+"${TOKEN_ARGS[@]}"} >/dev/null 2>&1; then
                success "Synced $key (value not displayed)"
            else
                warn "Could not add $key via CLI — set it manually in the Vercel dashboard"
            fi
        done
    else
        info "No new environment variables to sync."
    fi
    info "Values are transferred securely and never printed."
fi

# ═══════════════════════════════════════════════════════════════════════════════
step "Deploy"
# ═══════════════════════════════════════════════════════════════════════════════

# --yes skips the interactive project link/create prompts on the first run.
# stdout of `vercel deploy` is the deployment URL (progress goes to stderr).
PROJECT_ARGS=()
if [ -n "${VERCEL_PROJECT_NAME:-}" ]; then
    PROJECT_ARGS=(--project "$VERCEL_PROJECT_NAME" --create-if-missing)
fi

if [ -n "$DEPLOY_ENV" ]; then
    info "Deploying to production..."
    DEPLOY_URL="$(vercel deploy --prod --yes ${PROJECT_ARGS[@]+"${PROJECT_ARGS[@]}"} ${TOKEN_ARGS[@]+"${TOKEN_ARGS[@]}"} ${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"})"
else
    info "Deploying a preview..."
    DEPLOY_URL="$(vercel deploy --yes ${PROJECT_ARGS[@]+"${PROJECT_ARGS[@]}"} ${TOKEN_ARGS[@]+"${TOKEN_ARGS[@]}"} ${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"})"
fi

if [ -n "$DEPLOY_URL" ]; then
    success "Deployment finished: $DEPLOY_URL"
else
    success "Deployment finished."
fi

echo ""
echo "${C_BOLD}Next steps:${C_RESET}"
if [ -n "$DEPLOY_URL" ]; then
    echo "  • Open $DEPLOY_URL and verify /login loads."
    echo "  • Runtime logs:  vercel logs $DEPLOY_URL"
else
    echo "  • Open the deployment URL printed above and verify /login loads."
    echo "  • Runtime logs:  vercel logs <deployment-url>"
fi
echo "  • Confirm required env vars:  vercel env ls production"
echo "  • Platform limits and troubleshooting: docs/VERCEL_DEPLOYMENT.md"
