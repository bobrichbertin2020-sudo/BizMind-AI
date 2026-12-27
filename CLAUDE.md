# BIZMIND AI — Claude Code Instructions

## Project Overview
Rwanda-first AI-powered business intelligence platform. Built with Next.js 15, TypeScript, Supabase, OpenAI.

## Development Rules
- Never commit `.env.local` or any file containing secrets
- Run `npm run type-check` before claiming any TypeScript task is complete
- All database changes must go through migration files in `supabase/migrations/` (next number in sequence, e.g. `012_name.sql`), written to be safe to re-run (`IF NOT EXISTS`, `DROP ... IF EXISTS`)
- After adding a migration, apply it with `npm run db:plan` (check) then `npm run db:push` — the owner has approved applying migrations automatically. Never edit a migration that has already been applied; add a new one
- `SUPABASE_DB_URL` in `.env.local` holds the DB password: never print, log or commit it
- Never bypass RLS — test policies when adding new tables
- Server-side only: `OPENAI_API_KEY`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, payment provider keys
- AI provider (OpenAI or Gemini) is set by the active model version in Admin → AI; all calls go through `src/lib/ai/llm.ts`
- Public safe: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_URL`

## Key Architecture Decisions
- API key and model configuration are INDEPENDENT — model upgrades never replace API keys
- All monetary values use `NUMERIC(15,2)` in Postgres, never `FLOAT`
- Multi-tenant: every business table has `business_id` or `org_id` with RLS policies
- AI version management: every model/prompt change must create a versioned record

## Directory Structure
```
src/
  app/           # Next.js App Router pages
  components/    # React components
    ui/          # Base shadcn/ui components
    auth/        # Auth-specific components
    dashboard/   # Dashboard components
    business/    # Business management
    ai/          # AI advisor components
  lib/           # Utilities
    supabase/    # Supabase clients (client.ts, server.ts)
    ai/          # AI orchestration
    finance/     # Financial calculation engine
  types/         # TypeScript types
    database.ts  # Supabase table types
supabase/
  migrations/    # SQL migration files (run in order)
  seed.sql       # Rwanda seed data
```

## Commands
- `npm run dev` — Start dev server with Turbopack
- `npm run build` — Production build
- `npm run type-check` — TypeScript check without emit
- `npm run lint` — ESLint check
- `npm run db:status` / `db:plan` / `db:push` — list, preview, apply Supabase migrations (remote DB via `SUPABASE_DB_URL`)

## Milestone Status
See `memory/milestone_progress.md` for current progress.
