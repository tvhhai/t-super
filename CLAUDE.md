# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with this repository.

## What this is

T-super is a **proposed** governed memory infrastructure for enterprise AI agents — a memory engine (schema, lifecycle, permission-aware retrieval, provenance, workflow state, SDK/API) rather than another RAG framework. RAG is meant to be one retrieval technique inside it, not the foundation. See [docs/business/overview.md](docs/business/overview.md) for the full positioning and [docs/business/competitive-analysis.md](docs/business/competitive-analysis.md) for why the core shouldn't be built on LangChain/LlamaIndex/RAG-Anything.

**Current state: Phase 4 (partial) implemented and running.** The repo has working source code under `src/`, a Hono HTTP server (`pnpm start`), an MCP stdio server (`pnpm mcp`), 118 tests passing against Supabase cloud, a runnable customer-support demo (`pnpm demo:seed` + `pnpm demo:run`), and an **Admin UI** served at `/admin/*`. Full governance lifecycle: write, recall, dispute, review/approve/reject, provenance, session summarization, workflow state, explain, stats, entity recall. JWT Bearer auth (HS256, `JWT_SECRET`), role-based gate on reviewer/admin endpoints, tenant rate limiting (200 req/min). Phase 4 follow-on: Enterprise SSO, connector framework, multimodal ingestion, advanced reranking.

## docs/

MD files are the source of truth; each has a collocated HTML viewer (`docs/_html/`) that should be regenerated, never hand-edited, when the MD changes. Full conventions (folder purposes, path mapping, rendering rules) live in [docs/AGENTS.md](docs/AGENTS.md) — read it before touching anything under `docs/`. The reader shell is `docs/index.html`, navigation is driven by `docs/docs.manifest.js`.

Key docs:

- [docs/business/overview.md](docs/business/overview.md) — what T-super is and why.
- [docs/business/requirements.md](docs/business/requirements.md) — MVP scope, functional/non-functional requirements.
- [docs/architecture/overview.md](docs/architecture/overview.md) + [docs/architecture/decisions/](docs/architecture/decisions/) — proposed architecture, data model, ADRs.
- [docs/engineering/api.md](docs/engineering/api.md) — current REST contract for all endpoints: `remember`, `recall`, `dispute`, `listReview`, `approveMemory`, `rejectMemory`, `getProvenance`, `summarizeSession`, `updateWorkflowState`, plus the planned `explain` API. Also documents the MCP server.
- [docs/product/roadmap.md](docs/product/roadmap.md) — phased roadmap and initial backlog.
- [docs/release/RELEASE_NOTES.md](docs/release/RELEASE_NOTES.md) — product journal: baseline + newest-first changelog of every meaningful doc/product change, so the project's evolution is readable without `git log`. **Add an entry here for any meaningful structural change to `docs/`** (new domain, reorganization, restyle, audit) — see [docs/AGENTS.md → Release notes](docs/AGENTS.md#release-notes) for the entry format and the newest-on-top/append-only rule.

## Commands

```bash
pnpm install          # install dependencies (also installs admin/ workspace)
pnpm start            # start HTTP server (reads .env automatically)
pnpm mcp              # start MCP stdio server (for Claude Desktop / Claude Code)
pnpm test             # run all tests (reads .env automatically)
pnpm typecheck        # TypeScript check
pnpm db:generate      # regenerate migration from schema.ts changes
pnpm db:migrate       # apply pending migrations to Supabase
pnpm demo:seed        # seed customer-support demo data
pnpm demo:run         # run governance lifecycle demo scenario
pnpm admin:build      # build admin UI → admin/dist/ (serve via Hono at /admin/*)
pnpm admin:dev        # start admin Vite dev server (for UI development)
```

## Source layout

```
admin/                        # Admin UI (Vite + React 18 SPA, served at /admin/*)
  src/
    App.tsx                   # Tab switcher — auto-navigates to Settings if no token
    api.ts                    # apiFetch() — injects Authorization header; getSettings/saveSettings/clearSettings
    types.ts                  # ReviewListItem, ReviewListResult, TenantStats
    tabs/
      ReviewQueue.tsx         # POST /memories/review → table; approve/reject per row
      Stats.tsx               # POST /stats → stat cards + Recharts BarChart
      Settings.tsx            # JWT token + tenantId + userId → localStorage
  package.json                # Vite, React, Tailwind, shadcn, Recharts
  vite.config.ts              # base: "/admin/", outDir: "dist"

src/
  index.ts                    # HTTP server entrypoint
  server.ts                   # Hono app factory (createApp) — ~60 lines; mounts route modules + middleware
  routes/                     # Hono route factories — one file per domain
    utils.ts                  # shared validate() helper (zValidator wrapper)
    memories.ts               # POST /memories, GET/PATCH/DELETE /memories/:id, batch, search, context, archive
    governance.ts             # dispute, review, approve, reject, provenance
    sessions.ts               # sessions/summarize, workflow-states
    entities.ts               # entities/recall
    explain.ts                # memories/:id/explain
    stats.ts                  # stats + audit-log (reviewer/admin only)
    demo.ts                   # demo/reset, demo/seed, demo/step/* (admin only)
    auth.ts                   # auth/generate-token (with globalRateLimit)
  core/
    types.ts                  # shared types (MemoryType, Sensitivity, Scope, Actor)
    schemas.ts                # Zod validation schemas for all API inputs
    errors.ts                 # apiErr() factory
    hash.ts                   # content_hash — dedup key; sha256() for access_log
    scope.ts                  # scopeTuple — stable scope serialization
    permission-sql.ts         # visibilityPermissionSql, sensitivityPermissionSql
    stats.ts                  # getTenantStats
    demo-steps.ts             # demo scenario step runners
    memory/                   # memory CRUD, recall, context, entity, explain
      remember.ts             # write path: atomic upsert → embed → conflict detection
      recall.ts               # read path: recallHybrid() FTS+RRF, recall() vector-only
      get-memory.ts           # getMemoryById
      update-memory.ts        # updateMemory (in-place or revise)
      delete-memory.ts        # deleteMemory (soft-delete)
      archive-memory.ts       # archiveMemory
      context.ts              # assembleContext — ranked context window
      entity.ts               # getMemoriesByEntity
      explain.ts              # explainMemory — why a memory was recalled
    governance/               # dispute, review lifecycle, provenance
      dispute.ts              # mark memory disputed
      review.ts               # listReview, approveMemory, rejectMemory
      provenance.ts           # getProvenance — full audit trail for a memory
    session/                  # session summarization, workflow state
      summarize-session.ts    # aggregate session memories → workflow memory
      update-workflow-state.ts # upsert workflow_states
    helpers/
      conflict-detection.ts   # runConflictDetection (called inside transactions)
      conflict-cleanup.ts     # resolveOpposingConflicts (called inside transactions)
      with-locked-memory.ts   # withLockedMemory — SELECT FOR UPDATE helper
  middleware/
    auth.ts                   # jwtAuth, resolveActor, resolveJwtActor, assertRole, signJwt
    rate-limit.ts             # tenantRateLimit (per-tenant), globalRateLimit (fixed-bucket)
    security-headers.ts       # X-Content-Type-Options, X-Frame-Options, CSP, X-Request-Id
    validate-uuid-param.ts    # validateUuidParam(paramName) — 400 on non-UUID :id
  adapters/
    embedding.ts              # EmbeddingAdapter interface + FakeEmbeddingAdapter
    gemini-embedding.ts       # GeminiEmbeddingAdapter (production)
    llm.ts                    # LLMAdapter interface
    openai-llm.ts             # OpenAICompatibleLLMAdapter (DeepSeek / Grok)
  mcp/
    tools.ts                  # MCP tool definitions wrapping all 5 core functions
    server.ts                 # McpServer factory (createMcpServer)
    index.ts                  # MCP stdio entrypoint (pnpm mcp)
  db/
    schema.ts                 # Drizzle table definitions — source of truth
    client.ts                 # makeDb() factory
    migrate.ts                # migration runner
    migrations/               # generated SQL + HNSW/GIN indexes appended manually
  sdk/
    client.ts                 # TSuperClient — typed HTTP client
    types.ts                  # exported SDK types
    index.ts                  # barrel export
```

## Working in this repo right now

- Treat `docs/architecture/` and `docs/business/requirements.md` as the design baseline — don't invent architecture that contradicts the recorded ADRs without flagging the conflict.
- `src/core/schemas.ts` is the validation boundary; all HTTP inputs are validated there before reaching core functions.
- `actor.userId` in every request body is the authoritative identity for audit and provenance — `remember` maps it to `createdBy`, `recall` uses it for `visibility='private'` checks.
- postgres-js expands JS arrays into multiple params — always use `sql.raw()` for vector literals and array literals (`ARRAY[...]::type[]`) in raw SQL queries.
