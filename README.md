# First In

Personal job application workspace. Architecture-first, local worker, Supabase production storage, and Codex CLI using your ChatGPT subscription.

## Try the dashboard

```sh
npm install
npm run dev
```

Open http://127.0.0.1:3000. The initial mode is **Fixture**. Click **Run fixture demo** to create a sample application and real PDF from synthetic data. No external job is applied to and no AI usage is consumed by this demo.

- **Applications:** searchable table, board, resume preview, timeline, and status notes.
- **Project progress:** verified tasks, evidence, blockers, and capability matrix.
- **Sources:** company-board configuration.
- **Setup:** your profile, automation rules, and readiness checks.

## Independent worker

```sh
npm run worker
```

The dashboard can close while the worker continues. Keep the Mac awake and connected for continuous monitoring. Fixture mode only reports health; use the demo button for fixture data.

## Checks and proof

```sh
npm run check
npm test
npm run build
npm run progress
npm run doctor
npm run test:api
npm run test:browser
npm run test:live-browser
npm run proof:codex
```

The Codex proof consumes your existing subscription allowance. It uses only the controlled profile under fixtures, returns validated fact IDs, and writes a PDF and proof record under ignored `.runtime/proof`. It does not apply to jobs. No API key is used.

## Connect Supabase

1. Create your Supabase project and owner email/password account.
2. Apply both SQL files in `supabase/migrations/` in filename order through the SQL editor or Supabase CLI. It creates tables, owner-read policies, service-role RPCs, a PGMQ queue, and private storage buckets.
3. Copy `.env.example` to `.env`, set `APP_MODE=dry-run`, project URL, anon key, service role key, and your auth user UUID as `OWNER_ID`. Keep this file private.
4. Restart the dashboard and worker. Sign in through Setup.
5. Complete your profile and add company boards under Sources. First polls baseline existing openings. Jobs without verified publication times are held for review.

The local dashboard never creates a production user silently. RLS and transactional RPCs must be validated against your Supabase instance before live use.

## Live status

**Live applications are disabled until you activate them.** The worker now connects employer-specific Lever form recipes to preparation, transactional daily reservations, one-attempt submission, confirmation receipts, and crash reconciliation. No real employer flow has been validated yet. Complete your profile, review a real dry run, approve the observed submit/confirmation controls, and explicitly activate in Setup. Changed forms, expired or revoked recipes, unknown answers, and challenges block new submissions. Other portals remain discovery-only or pending assessment.
