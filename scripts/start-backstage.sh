#!/usr/bin/env bash
# Start Backstage for local development.
# - GITHUB_TOKEN from the gh CLI: reads the repositories' catalog-info.yaml (change-intelligence is private) and
#   the live GitHub data on repository pages.
# - GitHub sign-in and write-access checks when ~/.ax-demo-secrets/github-oauth.env exists (see
#   app-config.github-auth.yaml); otherwise guest only, and everyone may act, as before.
# - A read-only static token for the Change Intelligence engine (semantic search, the AI Assistant), created once in
#   ~/.ax-demo-secrets/backstage-engine.env; the engine reads the same file (app-config.engine-access.yaml).
# - The UI dev server listens on ::1, behind change-intelligence's localhost relay (127.0.0.1:3000 → [::1]:3000).
set -euo pipefail
cd "$(dirname "$0")/.."

GITHUB_TOKEN="$(gh auth token)"
export GITHUB_TOKEN
export APP_CONFIG_app_listen_host='::1'

# TechDocs are built locally with mkdocs + techdocs-core from .techdocs-venv (see README)
if [[ -x .techdocs-venv/bin/mkdocs ]]; then
  export PATH="$PWD/.techdocs-venv/bin:$PATH"
  export NO_MKDOCS_2_WARNING=1
else
  echo "No .techdocs-venv: TechDocs pages will not build (see README)"
fi

# absolute paths: `yarn start` resolves --config relative to each package folder
configs=(--config "$PWD/app-config.yaml")
secrets="$HOME/.ax-demo-secrets/github-oauth.env"
if [[ -f "$secrets" ]]; then
  set -a; source "$secrets"; set +a
  if [[ -n "${AUTH_GITHUB_CLIENT_ID:-}" && -n "${AUTH_GITHUB_CLIENT_SECRET:-}" ]]; then
    configs+=(--config "$PWD/app-config.github-auth.yaml")
    echo "GitHub sign-in on; Change Intelligence actions need write access to reva-code/subscription-engine"
  fi
else
  echo "Guest sign-in only (no $secrets)"
fi

engine_env="$HOME/.ax-demo-secrets/backstage-engine.env"
if [[ ! -s "$engine_env" ]]; then
  mkdir -p "$(dirname "$engine_env")"
  (umask 077; printf 'CI_BACKSTAGE_TOKEN=%s\n' "$(openssl rand -hex 32)" > "$engine_env")
  echo "Created a read-only Backstage token for the Change Intelligence engine in $engine_env"
fi
set -a; source "$engine_env"; set +a
configs+=(--config "$PWD/app-config.engine-access.yaml")

exec yarn start "${configs[@]}"
