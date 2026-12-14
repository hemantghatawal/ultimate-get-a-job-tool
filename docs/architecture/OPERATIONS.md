# Operating the personal worker

## Development

Use Node 22 or newer (validated here on Node 25). Run `npm install`, `npm run dev`, and `npm run worker` in separate terminals. The dashboard binds only to 127.0.0.1:3000. Default mode is fixture and cannot make real submissions. For the Chromium-based preparation worker, install its browser using `npx playwright install chromium` before enabling actual dry runs.

## Production configuration

Supabase environment values live in root `.env`, ignored by Git. The dashboard loads that file server-side; the worker loads it through Node's env-file support. Use a private owner account and set OWNER_ID to that user's UUID. Apply migrations before starting dry-run mode. Sign in through Setup; access-token expiry requires signing in again. No user provisioning, purchases, or external project creation are automatic.

Once connected, run the Supabase-generated types command for your project and review the diff against packages/database/src/database.types.ts. The checked-in file is a baseline contract, not a claim that remote types have been generated.

## Visibility

- Dashboard: `/` or `/?view=applications`.
- Project progress: `/?view=progress`.
- Checklist: `PROGRESS.md`, generated with `npm run progress`.
- Worker heartbeat: dashboard sidebar; timestamps are real, not simulated activity.
- Rule changes/profile changes disable live mode and invalidate review.

## Failure recovery

Queue messages have a ten-minute visibility lease; the current AI timeout is three minutes. One worker owns each user's lease. Failures remain queued; the worker reports a safe error and backs off. Stop with Ctrl-C; it finishes/abandons the current operation and exits. If a worker crashes in `submitting`, reconcile instead of submitting again. The SQL reservation is retained for uncertain attempts. Lever submission and local-receipt reconciliation are implemented; selected employer forms still require real dry-run validation.

Local fixture writes are atomic and protected by a lock. If an OS crash leaves `.runtime/fixture.lock`, first verify no fixture worker or dashboard write is running, then remove that stale lock. Production never uses this file store.

## Tests

- `npm test`: domain, connector parsing, resume rendering, PostgreSQL migration/RLS/reservation checks. Embedded PostgreSQL substitutes Supabase auth/storage/pgmq interfaces, so a real project must still be verified.
- `npm run test:api`: local API smoke tests; requires a running dashboard in fixture mode. Changes only sample records and restores the pause setting.
- `npm run test:browser`: controlled local form with synthetic data. Uses installed Chrome on macOS or Playwright Chromium elsewhere. No employer is contacted.
- `npm run proof:codex`: consumes subscription allowance to generate a controlled resume proof; no API key and no job submission.

## External validation still pending

Real employer submission/reconciliation, additional eight platform integrations, live Gmail authorization/validation, and cloud hosting. Do not enable these by changing a database flag. Setup requires a reviewed real dry run, an approved employer recipe, and explicit activation.

## Read-only Gmail tracking

The connector is implemented but requires your Google OAuth configuration and consent before live validation.

1. In Google Cloud, enable Gmail API and create a **Desktop app** OAuth client. Configure your consent screen and test user if the app is in testing.
2. Add `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` to local `.env`.
3. Run `npm run gmail:connect`, open the printed official Google URL yourself, and authorize the read-only Gmail scope. The command uses a loopback callback, random state, and PKCE. It saves tokens in ignored `.runtime/gmail.json` with owner-only permissions. Never share this file.
4. Run `npm run gmail:sync` to validate one read. Set `GMAIL_SYNC_ENABLED=true` to poll every five minutes with the independent worker.
5. Open Responses to review unmatched or conflicting messages. Exact job URLs, established threads, or long confirmation references can associate messages. Company-name similarity never triggers an automatic status update. Manual status changes are protected.

The initial Gmail query covers the last 30 days with application/interview/offer/applying in the subject. It can miss messages outside that filter; the interface must not imply complete inbox coverage. The connector sends no email and does not mark mail read or modify labels. Google testing-mode grants may require periodic reconnection.

## Submission coordinator

`apps/worker/src/submission.ts` defines a tested, adapter-independent execution contract. It prepares without submitting, rechecks pause/profile/freshness, obtains an atomic reservation, attempts once, and requires confirmation. Timeouts and failed persistence become uncertain. Recovery invokes reconciliation instead of repeating submission. The worker selects an unexpired, unrevoked recipe matching the employer and form fingerprint. Passing controlled tests does not certify an employer.

## Employer-specific activation

After a real application dry run, inspect the PDF, answers and screenshot in Applications. Mark the package reviewed. The advanced approval form records the observed submit selector, confirmation selector, and confirmation text for that employer; do not guess these values. Approval expires after 30 days and can be revoked in Setup. Then explicitly enable automatic applications in Setup. Profile changes disable activation and require renewed review. The pause switch stops new reservations; recovery may still record confirmation for an earlier attempt.

The implementation currently supports Lever recipes only. Unconfirmed attempts never automatically retry. The local receipt is recovered even after pause or recipe expiry; if the process crashed before recording evidence, the application remains uncertain for manual reconciliation or a confidently matched Gmail confirmation.

Run `npm run test:live-browser` for the synthetic, intercepted form test. It exercises the real browser adapter without submitting to an employer.
