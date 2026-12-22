# AI Agents in Backstage

A Backstage app with four custom plugins that bring the AX Agent Control platform (sandboxed AI
coding agents on Google AX + Agent Substrate) into the developer portal. The original dashboard
(`ui/server.py` on port 8787) keeps running unchanged; Backstage only calls its existing API.

## The plugins

| Plugin | Package | What it does |
|---|---|---|
| **AI Agents page** | `plugins/ax-agents` (frontend) | `/ax-agents` in the sidebar: KPIs, nodes → worker pods with booked memory, agents with Pause / Suspend / Resume / Resume on node / Approve / Stop, results with diffs and branch/PR links, activity feed, audit trail |
| **Backend** | `plugins/ax-agents-backend` | `/api/ax-agents`: requires a signed-in user, validates input, records every action with Backstage's auditor and in an on-page audit trail, then calls the AX Agent Control server |
| **AI Agents tab** | `plugins/ax-agents` (`EntityContentBlueprint`) | On any catalog entity with the `ax-agents/repo: <owner>/<repo>` annotation: agents working on that repo, waiting for review, and the changes they made |
| **Run AI agents** template + `ax:run-agents` action | `plugins/scaffolder-backend-module-ax`, `catalog/templates/run-ax-agents` | A form to pick preloaded tasks per role (coder / test writer / docs writer), add your own, choose Simulate and Push. The action calls the backend **on behalf of the user who ran it**, so the run is audited under their name |

```
Browser ── Backstage frontend (3000): AI Agents page · entity tab · template form
               │ fetch plugin://ax-agents (user token)
Backstage backend (7007)
   ├─ ax-agents backend plugin ── auth check · validation · auditor ──┐
   └─ scaffolder ── ax:run-agents (token on behalf of the user) ───────┤
                                                                       ▼
                         AX Agent Control server (8787, unchanged) ── AX + Agent Substrate ── gVisor sandboxes
```

Catalog data in `catalog/entities.yaml` models the platform: domain, systems, components (portal, AX Agent Control, Google AX, Agent Substrate, AI coding agent, target repo), resources (cluster, worker pools, snapshot storage, databases) and their APIs. The Catalog Graph page opens on the dependency chain from the portal. Group `platform-team`, system `ax-agent-platform`,
components `ax-agent-control` and `tag-transition-target` (annotated with `ax-agents/repo`).

## Run it

1. Start the cluster and the AX Agent Control server as usual
   (`python3 ~/Desktop/google-ax-demo/ui/server.py`, http://localhost:8787).
2. Start Backstage:
   ```sh
   yarn install   # first time only
   scripts/start-backstage.sh   # frontend http://localhost:3000, backend http://localhost:7007
   ```
   The script sets `GITHUB_TOKEN` from `gh auth token` (Backstage reads the repositories' own `catalog-info.yaml`,
   and change-intelligence is private), binds the UI to `::1` behind change-intelligence's localhost relay, and
   turns on GitHub sign-in when `~/.ax-demo-secrets/github-oauth.env` exists (below).
   TechDocs are built on this Mac with MkDocs (once: `uv venv .techdocs-venv --python 3.12 &&
   uv pip install --python .techdocs-venv/bin/python mkdocs-techdocs-core`); the script puts it on PATH.
3. Open http://localhost:3000 and **Enter** as guest, or **Sign in** with GitHub.

GitHub sign-in and who may act (`app-config.github-auth.yaml`): create a GitHub OAuth App
(github.com/settings/developers → New OAuth App; Homepage `http://localhost:3000`, callback
`http://localhost:7007/api/auth/github/handler/frame`) and put its `AUTH_GITHUB_CLIENT_ID=` and
`AUTH_GITHUB_CLIENT_SECRET=` in `~/.ax-demo-secrets/github-oauth.env`. Then the sign-in page offers GitHub, your GitHub
login becomes your Backstage user, and in Change Intelligence only people with **write, maintain or admin** access to
`reva-code/subscription-engine` (`changeIntel.accessRepo`) can start runs, approve, implement, follow up or open pull
requests. Everyone else, guests included, can look: the page says why it is read-only and the action buttons are
disabled; the backend refuses those requests too (403, logged), and `GET /api/change-intel/me` tells who you are and
what you may do. Permissions are read from GitHub and cached 5 minutes. Without the file nothing changes: guest only,
everyone may act.

Repository pages: `subscription-engine` and `change-intelligence` each describe themselves in a `catalog-info.yaml`
at their root (a Resource of type `repository`). Backstage reads those files from GitHub, so anyone who can push to a
repository can edit its page (the Edit button opens the file on GitHub). The page adds three cards from the
change-intel plugin: **GitHub (live)** (recent commits, open pull requests, CI runs, who has access; from
`GET /api/change-intel/github/repos/:owner/:repo`, only for the repositories in `changeIntel.githubRepos`, cached
for a minute), **Change Intelligence** (indexed commit, graph size, test coverage and ticket runs; on the engine's own
repository, whether the engine is up) and **Built from this repository** (the entities that `dependsOn` it).

AI Assistant (`plugins/ai-assistant`, `plugins/ai-assistant-backend`): **AI Assistant** in the left panel. Ask
about the subscription-engine code, ticket runs, the catalog and TechDocs. The answer comes with clickable sources:
GitHub lines, runs, catalog pages and TechDocs pages. The Change Intelligence engine answers it (`POST
/assistant/ask`). It searches by meaning first, using local embeddings over code, runs, catalog and TechDocs. Then a
short Claude session may make up to 6 read-only tool calls through the engine's MCP server, which includes
`catalog_entity` for catalog details. The engine turns the sources into links, so a link always points at something
that exists.

Only people signed in with GitHub may ask. Guests see why, and the backend refuses them (403). Each person can have
one question running at a time, and every question is audited. Each question has its own LiteLLM budget
(`ci-assistant-question`) and is one Langfuse trace. **History**, on the left of the page, lists your own
conversations, newest first. Click one to reopen it and keep asking, or delete it. Only you see yours, and guests
have none. The engine keeps conversations for 30 days after they were last used. Reopening one does not call Claude.

The engine reads the catalog with a static token that may only read the catalog (`app-config.engine-access.yaml`).
The start script creates it once in `~/.ax-demo-secrets/backstage-engine.env`, and the engine reads the same file.
TechDocs search indexes are read from the local TechDocs folder. Backstage's `mcp-actions` is not used by the
assistant: it asks the catalog on the caller's behalf, which needs a token that could also register entities.

Configuration (`app-config.yaml`):

```yaml
axAgents:
  serverUrl: http://localhost:8787     # used by the backend plugin
  dashboardUrl: http://localhost:8787  # "Live dashboard" link on the page
```

## Demo path

1. **Create → Run AI agents**: tick tasks, keep *Simulate* on (or off with a working model key), Run.
2. **AI Agents** in the sidebar: watch agents land on pods, sleep while waiting (review, another
   agent, rate limit), suspend one and **Resume on** the other node, then **Approve all waiting**.
3. **Catalog → tag-transition-target → AI Agents** tab: the same agents from the repo's point of view,
   with results and PR links.
4. **Audit trail** on the AI Agents page: every run, approval, suspend and resume with the user who did it.

## Notes

- Built on Backstage 1.55 with the new frontend system. `yarn install` needed a `got` resolution in
  the root `package.json` because a published dependency references a patch file it does not ship.
- Guest sign-in only (`auth.providers.guest`). For real permissions, add an SSO provider and a
  permission policy (for example, only the owning team can approve its repo's agents).
- The backend's audit trail shown on the page is in memory; the Backstage auditor events go to the
  backend log.

## Agent Factory integration

Four more custom packages connect [Agent Factory](../agent-factory) (the Super Agent that reuses or
creates specialist agents and runs them as a team) to the portal:

| Package | What it provides |
|---|---|
| `plugins/agent-factory` (frontend) | **Agent Factory page** (`/agent-factory`): ask the Super Agent, approve or reject its plan, see its reuse/create decisions with scores, the plan, the final answer, the agent registry and an audit trail. **Agent Factory tab** on every agent's catalog page: its role, skills, model and the tasks it worked on |
| `plugins/agent-factory-backend` | `/api/agent-factory`: signed-in users only, validated, every submit/approve/reject/cancel audited, then calls Agent Factory's API (`agentFactory.baseUrl`, default :8000) |
| `plugins/catalog-backend-module-agent-factory` | Mirrors the registry into the catalog every minute: each agent is a Component (`ai-agent`, part of `agent-factory`), each skill a Resource (`agent-skill`) its agents depend on. Agents the Super Agent creates appear automatically |
| `plugins/scaffolder-backend-module-agent-factory` + `catalog/templates/ask-agent-factory` | **Ask the Agent Factory** template; the `agent-factory:run-task` action submits on behalf of the user |

Agent Factory itself is unchanged. Start it with `~/Desktop/start-ax-demo.sh` (API on :8000 without
the LiteLLM proxy, UI on :5173), or by hand as its README describes.
