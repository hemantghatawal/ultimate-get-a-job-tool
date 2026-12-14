import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  initialState,
  newApplication,
  Profile,
  type Job,
  type Snapshot,
  type Application,
} from "../packages/domain/src/index";
import {
  submitApplication,
  type SubmissionRepository,
  type VerifiedSubmissionAdapter,
} from "../apps/worker/src/submission";
const profile = Profile.parse(
  JSON.parse(await readFile("fixtures/profile.json", "utf8")),
);
function harness() {
  const now = new Date().toISOString();
  const job: Job = {
    id: "submit-test",
    source: "Controlled",
    sourceId: "one",
    company: "Controlled form",
    title: "Frontend Engineer",
    location: "Remote",
    url: "https://example.test/job",
    description: "Controlled test",
    postedAt: now,
    firstSeenAt: now,
    timestampConfidence: "verified",
    baseline: false,
    repost: false,
    requisitionId: null,
    requirements: [],
  };
  let state: Snapshot = {
    ...initialState(),
    mode: "live",
    profile,
    dryRunReviewed: true,
    settings: { ...initialState().settings, liveEnabled: true },
  };
  let app: Application = {
    ...newApplication(job),
    stage: "ready",
    score: 60,
    resumePath: "immutable.pdf",
  };
  let reserved = false,
    calls = 0,
    reconciliations = 0;
  const repository: SubmissionRepository = {
    load: async () => ({
      state: structuredClone(state),
      application: structuredClone(app),
    }),
    reserve: async () => {
      if (state.settings.paused) throw Error("paused");
      if (reserved) return false;
      reserved = true;
      return true;
    },
    save: async (value) => {
      app = structuredClone(value);
    },
  };
  const adapter: VerifiedSubmissionAdapter = {
    verifiedFor: async () => true,
    prepare: async () => ({
      fingerprint: "form-v1",
      answers: { name: profile.name },
    }),
    submit: async () => {
      calls++;
      return { kind: "confirmation", reference: "TEST-CONFIRMED", at: now };
    },
    reconcile: async () => {
      reconciliations++;
      return null;
    },
  };
  return {
    repository,
    adapter,
    get app() {
      return app;
    },
    set app(value) {
      app = value;
    },
    state,
    get calls() {
      return calls;
    },
    get reconciliations() {
      return reconciliations;
    },
    get reserved() {
      return reserved;
    },
  };
}
test("qualifying application submitted once and evidence recorded", async () => {
  const h = harness();
  assert.equal(
    (await submitApplication(h.app.id, h.repository, h.adapter)).status,
    "submitted",
  );
  assert.equal(h.calls, 1);
  assert.equal(h.app.stage, "submitted");
  assert.ok(h.app.submittedAt);
  assert.equal(h.app.evidence[0].reference, "TEST-CONFIRMED");
  assert.equal(
    (await submitApplication(h.app.id, h.repository, h.adapter)).status,
    "blocked",
  );
  assert.equal(h.calls, 1);
});
test("pause arriving during preparation prevents reservation and submission", async () => {
  const h = harness();
  h.adapter.prepare = async () => {
    h.state.settings.paused = true;
    return { fingerprint: "v1", answers: {} };
  };
  assert.equal(
    (await submitApplication(h.app.id, h.repository, h.adapter)).status,
    "blocked",
  );
  assert.equal(h.reserved, false);
  assert.equal(h.calls, 0);
});
test("profile changing during preparation invalidates the package", async () => {
  const h = harness();
  h.adapter.prepare = async () => {
    h.state.profile.name = "Changed";
    return { fingerprint: "v1", answers: {} };
  };
  const result = await submitApplication(h.app.id, h.repository, h.adapter);
  assert.ok(result.reasons.includes("Profile changed during preparation"));
  assert.equal(h.calls, 0);
});
test("dry-run never calls prepare or submit", async () => {
  const h = harness();
  h.state.mode = "dry-run";
  h.adapter.prepare = async () => {
    throw Error("must not reach browser");
  };
  assert.equal(
    (await submitApplication(h.app.id, h.repository, h.adapter)).status,
    "blocked",
  );
  assert.equal(h.calls, 0);
});
test("unverified connector and missing required questions block", async () => {
  const h = harness();
  h.adapter.verifiedFor = async () => false;
  assert.equal(
    (await submitApplication(h.app.id, h.repository, h.adapter)).status,
    "blocked",
  );
  assert.equal(h.reserved, false);
  h.adapter.verifiedFor = async () => true;
  h.adapter.prepare = async () => {
    throw Error("Unknown required question");
  };
  assert.equal(
    (await submitApplication(h.app.id, h.repository, h.adapter)).status,
    "blocked",
  );
  assert.equal(h.reserved, false);
});
test("timeout after submission retains reservation and reconciles instead of resubmitting", async () => {
  const h = harness();
  h.adapter.submit = async () => {
    throw Error("Timeout after click");
  };
  assert.equal(
    (await submitApplication(h.app.id, h.repository, h.adapter)).status,
    "submission_uncertain",
  );
  assert.equal(h.reserved, true);
  assert.equal(h.app.stage, "submission_uncertain");
  assert.equal(
    (await submitApplication(h.app.id, h.repository, h.adapter)).status,
    "submission_uncertain",
  );
  assert.equal(h.reconciliations, 1);
  h.adapter.reconcile = async () => ({
    kind: "email",
    reference: "confirmation-message",
    at: new Date().toISOString(),
  });
  assert.equal(
    (await submitApplication(h.app.id, h.repository, h.adapter)).status,
    "submitted",
  );
});
test("restart in submitting reconciles without calling submit", async () => {
  const h = harness();
  h.app = { ...h.app, stage: "submitting" };
  await submitApplication(h.app.id, h.repository, h.adapter);
  assert.equal(h.calls, 0);
  assert.equal(h.app.stage, "submission_uncertain");
});
test("no confirmation never counts as submitted", async () => {
  const h = harness();
  h.adapter.submit = async () => null;
  await submitApplication(h.app.id, h.repository, h.adapter);
  assert.equal(h.app.stage, "submission_uncertain");
  assert.equal(h.app.submittedAt, null);
});
test("database failure after confirmed submit becomes uncertain, not an unsafe retry", async () => {
  const h = harness();
  const original = h.repository.save;
  h.repository.save = async (a) => {
    if (a.stage === "submitted") throw Error("Database connection lost");
    await original(a);
  };
  const result = await submitApplication(h.app.id, h.repository, h.adapter);
  assert.equal(result.status, "submission_uncertain");
  assert.equal(h.calls, 1);
  assert.equal(h.app.stage, "submission_uncertain");
  assert.equal(h.reserved, true);
});
test("concurrent attempts reserve once", async () => {
  const h = harness();
  const results = await Promise.all([
    submitApplication(h.app.id, h.repository, h.adapter),
    submitApplication(h.app.id, h.repository, h.adapter),
  ]);
  assert.equal(h.calls, 1);
  assert.ok(results.some((r) => r.status === "submitted"));
  assert.ok(
    results.some(
      (r) => r.status === "already_reserved" || r.status === "blocked",
    ),
  );
});
test('late reservation rejection does not submit or abort the worker loop',async()=>{
 const h=harness();h.repository.reserve=async()=>{throw Error('Daily application limit reached');};
 assert.equal((await submitApplication(h.app.id,h.repository,h.adapter)).status,'blocked');
 assert.equal(h.calls,0);assert.equal(h.app.stage,'ready');
});
