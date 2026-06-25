# T-super

Governed memory infrastructure for enterprise AI agents. This repo currently
contains the **walking skeleton** of the owned governance layer: `remember`
(dedup + conflict detection) and `recall` (scope/sensitivity/permission pushed
down to Postgres). See [docs/](docs/) for the full design and ADRs.

## Prerequisites

- Node.js 20+, pnpm
- Supabase project (cloud or local with Docker + Supabase CLI)

## Setup

```bash
pnpm install
cp .env.example .env
# Fill in DATABASE_URL in .env with your Supabase connection string
# (Project Settings > Database > Connection string > URI, use "Transaction" mode)
pnpm db:migrate
pnpm test
```

## Environment

```env
DATABASE_URL=postgresql://postgres.[project-ref]:[password]@aws-0-[region].pooler.supabase.com:6543/postgres
```

## What works today

- `pnpm start` runs a Hono HTTP server with routes for `POST /memories`,
  `POST /memories/search`, `POST /memories/:id/dispute`,
  `POST /sessions/summarize`, and `PUT /workflow-states`.
- `remember(db, embed, input)` — stores a memory; dedups identical content in
  the same scope; flags conflicts (tier 1 structured-key, tier 2 similarity)
  into `needs_review`.
- `recall(db, embed, req)` — returns memory the actor is allowed to see, with
  scope hierarchy, sensitivity clearance, and permission enforced in one SQL
  query.
- `recallHybrid(db, embed, req)` — combines vector search with PostgreSQL FTS
  using Reciprocal Rank Fusion.
- `dispute`, `summarizeSession`, and `updateWorkflowState` are implemented and
  covered by tests.

## Not yet built

MCP server, SDK packaging, `explain`, tier-3 LLM conflict judge, and the auth /
admin layers that would make this a full roadmap Phase 1 delivery. See
[docs/product/roadmap.md](docs/product/roadmap.md).
