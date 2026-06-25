# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with this repository.

## What this is

T-super is a **proposed** governed memory infrastructure for enterprise AI agents — a memory engine (schema, lifecycle, permission-aware retrieval, provenance, workflow state, SDK/API) rather than another RAG framework. RAG is meant to be one retrieval technique inside it, not the foundation. See [docs/business/overview.md](docs/business/overview.md) for the full positioning and [docs/business/competitive-analysis.md](docs/business/competitive-analysis.md) for why the core shouldn't be built on LangChain/LlamaIndex/RAG-Anything.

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
