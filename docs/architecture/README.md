# Architecture

First In is a single-owner, local-first application. The dashboard runs on loopback; it is not a public service. Next.js serves the UI and validates authenticated mutations. A separate Node worker performs discovery, Codex execution, document rendering, and browser preparation. Supabase owns production records and durable work. Local JSON storage is fixture-only, never a production fallback.

```mermaid
flowchart LR
  Boards[Company boards] --> Worker[Node worker]
  UI[Next.js dashboard] --> DB[(Supabase Postgres and queues)]
  DB --> Worker
  Worker --> CLI[Codex CLI / ChatGPT subscription]
  CLI --> PDF[Validated fact selection / PDF]
  PDF --> Browser[Playwright preparation]
  Browser --> DB
  Worker --> DB
  DB --> UI
```

## Boundaries and decisions

- TypeScript across UI and worker reduces duplicated validation. Python/FastAPI is unnecessary for current I/O-heavy work.
- Next.js keeps private server endpoints and React together; Vite alone would need a separate server.
- Supabase PostgreSQL models application/resume/history relationships and owner isolation. Firestore/MongoDB are not needed. Supabase Queues avoids adding Redis/BullMQ.
- Playwright provides stable form automation primitives. No production adapter is called verified based solely on controlled-form tests. Selenium/Puppeteer are alternatives, not dependencies.
- Codex runs via the official executable and existing ChatGPT login. The child receives no Supabase or browser credentials. User config is ignored, shell tools disabled, and task files are temporary. This is defense in depth, not an OS-level guarantee that a same-user process cannot read other files. Harden isolation before enabling model tools.
- Extractive resume v1 selects and orders verified facts. Free paraphrasing is deferred until claim-level verification exists. Unknown or unsupported Unicode blocks rendering rather than silently corrupting text.

## State and reliability

Shared domain schemas define transitions. A submitted state requires confirmation evidence. Queue delivery is not exactly-once external submission: reservation, unique application keys, and reconciliation must enforce that boundary.

One worker holds an owner lease. A queue message remains until acknowledged. Failures retain messages for retry. Jobs are checked again after AI processing. Production submission is deliberately disabled until a concrete adapter has been certified, with no generic click-submit fallback.

The database reserves an application under a locked settings row. Uncertain attempts retain their daily allocation. Daily boundaries are Asia/Kolkata. Pause prevents new work; an already-running remote operation may complete before pause is observed.

## Source facts

Greenhouse updated_at is not treated as datePosted. Lever public postings are also normalized without assuming publication time. Unknown dates require evidence before automatic eligibility. Existing listings are baselined. Similar company/title/location records are marked ambiguous, not silently collapsed.

## Security

Owner-only RLS read policies; writes occur through authenticated server routes and the worker's service role. Service credentials are not browser-visible. Resume storage is private with owner-folder read policies. Local mutations enforce loopback host and same-origin checks. The dashboard's session cookie is HttpOnly and SameSite Strict; it expires and requires reauthentication. The local HTTP cookie must become Secure under HTTPS before remote deployment.

No secrets in Git, fixture data, progress records, URLs, or logs. Never expose the local server publicly. Supabase migration testing on a real or local Supabase instance is required before production activation.

## Evidence vs implementation

A compiled adapter is implemented, not verified against an employer. The progress manifest distinguishes code tests, fixture proof, and live integration proof. Migrations are not marked deployed without an actual database test. Gmail and additional source adapters are roadmap items until implemented and verified.
