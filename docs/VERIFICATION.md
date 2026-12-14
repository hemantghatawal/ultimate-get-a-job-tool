# Verification record

Verified locally on 12 November 2026.

## Passed

- TypeScript check: `npm run check`.
- Production Next.js build: `npm run build`.
- 53 unit/integration tests covering eligibility, freshness, reposts, duplicate detection, missing mandatory answers, fact provenance, malformed model output, India day boundaries, confirmation requirements, manual-status protection, and PDF pagination.
- Embedded PostgreSQL migration and behavior: row-level reads, denied direct writes, restricted RPCs, deduplicated queue enqueue, owner lease, daily-cap reservation, pause, threshold guard, immutable submitted package, and atomic history persistence. Supabase-specific auth, storage, and pgmq interfaces were shimmed. Actual Supabase extension behavior remains unverified.
- Local API checks: fixture application and PDF, pause persistence, cross-origin rejection, blocked activation, rejected false submission, and missing artifact response.
- Controlled Playwright browser form: fill known answers, PDF upload, missing required question, blocked automatic POST, and blocked accidental submit. Synthetic profile only; no employer contacted.
- Existing ChatGPT-authenticated Codex CLI proof: valid structured match, only verified fact IDs, and one-page PDF. Proof output is in ignored `.runtime/proof/result.json`. This verifies one invocation, not sustained Plus capacity.
- UI inspection: fixture creation, application details/timeline, table search/no-result state, board view, progress screen, desktop and mobile layouts.
- PDF visual inspection: rendered proof page, legible text, no overlap or clipping.

- Submission coordinator: 11 controlled tests covering single-attempt behavior, pause/profile changes during preparation, concurrent reservations, ambiguous outcomes, recovery, and database failure after confirmation.
- Gmail matching: exact URL association, rejection of URL prefixes, ambiguous candidates, manual override protection, quoted history, and multipart decoding. OAuth and live inbox access remain unverified.

## Not certified

- Real Supabase deployment, real owner sign-in, or real storage permissions.
- An employer-specific application submission or confirmation/reconciliation flow.
- The user's resume quality, matching calibration, or screening answers.
- Live Gmail OAuth/read access and the eight additional platform integrations.
- Continuous throughput under the user's ChatGPT Plus allowance.

The application stays in fixture mode by default. No real job applications were submitted.

## Live workflow implementation — 12 November 2026

The independent worker now invokes the submission coordinator using approved employer-specific Lever recipes. New migration `202611120002_live_workflow.sql` implements recipe ownership, transactional activation/reservation guards, and atomic profile-change deactivation. Apply both migrations in order.

`npm run test:live-browser` uses intercepted synthetic pages to exercise the browser adapter. It validates approved screening answers, no submission during preparation, one submission, observed confirmation, local receipt recovery, and changed-form rejection. This is not evidence that any real employer flow works. Actual Supabase, resume/profile onboarding, target employer review, Gmail consent and eight additional platforms remain outstanding.
