# Project progress

Updated: 2026-11-11T23:59:44.387162Z

Current milestone: **M2**

Next: Connect Supabase and your verified profile, add target company boards, then validate a real employer application in dry-run mode.

Open the local dashboard at http://127.0.0.1:3000 and select Project progress.

## M0 · Architecture & structure

A clear foundation, safe defaults, and a visible delivery checklist.

- [x] **Workspace, contracts, and architecture decisions** — verified
  - Evidence: TypeScript check and production Next.js build pass. See docs/architecture/README.md.
- [x] **Supabase migrations, access policies, and queue contracts** — verified
  - Evidence: Migration, RLS, queue deduplication, and owner leasing pass in embedded PostgreSQL with Supabase shims. Real deployment still pending.
- [x] **Project progress screen and generated checklist** — verified
  - Evidence: Dashboard inspected; PROGRESS.md generated from this manifest.

## M1 · Subscription & resume proof

Use ChatGPT Plus through Codex to produce a grounded resume.

- [x] **Subscription-backed structured output** — verified
  - Evidence: Actual signed-in Codex CLI returned schema-valid match and verified fact IDs. Evidence: .runtime/proof/result.json.
- [x] **Verified-fact PDF rendering and fixture pipeline** — verified
  - Evidence: PDF rendering/pagination tests pass. One-page subscription proof visually inspected.

## M2 · Discovery & tracking

Connect boards, qualify fresh roles, and keep application history.

- [x] **Discovery parsing, deduplication, and publication-time validation** — verified
  - Evidence: Greenhouse/Lever payload parsing, duplicate detection, and exact JobPosting datePosted tests pass. No real board certified.
- [x] **Fixture application tracker, timeline, search, and board** — verified
  - Evidence: Browser: fixture application, detail timeline, table search, and board verified. API: pause, PDF response, and guards pass.
- [ ] **Validate against your Supabase project** — blocked
  - Blocker: Supabase project credentials and owner account are not configured.

## M3 · Application dry run

Inspect a prepared application before allowing submissions.

- [x] **Controlled-form browser safety tests** — verified
  - Evidence: npm run test:browser: controlled form fill/upload, missing required answer, autosave and accidental-submit blocking pass.
- [ ] **Verify a selected employer form with your profile** — blocked
  - Blocker: Requires your profile and a selected target form.

## M4 · Controlled live applications

Confirmed submissions with limits, pause, and recovery.

- [x] **SQL reservation and activation guards (controlled tests)** — verified
  - Evidence: Both migrations pass embedded PostgreSQL checks with Supabase shims: owner RLS, daily cap, pause, employer-specific approval, revocation, and profile-change deactivation. Actual Supabase deployment pending.
- [x] **Submission coordinator and crash reconciliation (controlled tests)** — verified
  - Evidence: Worker is wired to the tested coordinator and Lever browser adapter. Controlled browser tests cover no preparation submission, one submit, confirmation receipt recovery, approved answers, and changed-form rejection. Real employer validation pending.
- [ ] **Certified production submission and reconciliation** — blocked
  - Blocker: Implementation complete for reviewed Lever forms; requires your Supabase project, profile, real dry run, employer-specific recipe and explicit activation.

## M5 · Coverage & responses

Expand platform coverage and connect application emails.

- [ ] **Assess the eight additional job platforms** — not started
  - Evidence: Only Greenhouse/Lever discovery and Lever preparation/submission are implemented. The eight additional platforms remain unimplemented; no support claim is made.
- [x] **Read-only Gmail connector, matching, and response review** — verified
  - Evidence: Matching tests cover exact association, ambiguity, manual overrides, quoted history, and multipart decoding. OAuth/read code implemented; live connection not yet tested.
- [ ] **Authorize and validate Gmail with your account** — blocked
  - Blocker: Requires a Google Desktop OAuth client and your read-only consent. No email has been accessed.

## Setup needed

- **Connect your Supabase project:** Create the project, apply migrations, and add the URL, keys, and owner ID to the local .env. Never paste secrets into project progress.
- **Add your verified career profile:** Complete Setup with your base resume, target roles, locations, and verified achievements.
- **Choose company boards:** Add Greenhouse or Lever board slugs in Sources. Platform discovery does not certify automatic submission.
- **Verify a real application flow:** No production submission adapter is certified. Live activation remains blocked until an employer form is dry-run tested and reviewed.
- **Optional: connect Gmail response tracking:** Configure your Google Desktop OAuth client locally, then run npm run gmail:connect. Google consent and live validation are still pending.
