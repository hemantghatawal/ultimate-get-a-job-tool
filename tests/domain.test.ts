import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  Settings,
  Profile,
  Match,
  eligibility,
  validatedFacts,
  indiaDay,
  newApplication,
  transition,
  submissionBlockers,
  initialState,
  type Job,
} from "../packages/domain/src/index";
const profile = Profile.parse(
  JSON.parse(await readFile("fixtures/profile.json", "utf8")),
);
const now = new Date("2026-11-11T12:00:00Z");
const job: Job = {
  id: "test",
  source: "Lever",
  sourceId: "one",
  company: "Test",
  title: "Frontend Engineer",
  location: "Remote",
  url: "https://jobs.lever.co/test/one",
  description: "React",
  postedAt: "2026-11-11T11:00:00Z",
  firstSeenAt: now.toISOString(),
  timestampConfidence: "verified",
  baseline: false,
  repost: false,
  requisitionId: null,
  requirements: [],
};
const settings = Settings.parse({});
test("defaults match user requirements", () =>
  assert.deepEqual(settings, {
    threshold: 60,
    freshnessHours: 24,
    dailyLimit: 25,
    paused: false,
    liveEnabled: false,
    timezone: "Asia/Kolkata",
  }));
test("fresh matching role qualifies", () =>
  assert.equal(eligibility(job, profile, settings, now).ok, true));
test("24-hour boundary is inclusive; older excluded", () => {
  assert.equal(
    eligibility(
      { ...job, postedAt: "2026-11-10T12:00:00Z" },
      profile,
      settings,
      now,
    ).ok,
    true,
  );
  assert.equal(
    eligibility(
      { ...job, postedAt: "2026-11-10T11:59:59Z" },
      profile,
      settings,
      now,
    ).ok,
    false,
  );
});
test("unknown dates cannot qualify", () =>
  assert.equal(
    eligibility(
      { ...job, postedAt: null, timestampConfidence: "unknown" },
      profile,
      settings,
      now,
    ).needsInput,
    true,
  ));
test("future dates and baselines excluded", () => {
  assert.equal(
    eligibility(
      { ...job, postedAt: "2026-11-12T11:00:00Z" },
      profile,
      settings,
      now,
    ).ok,
    false,
  );
  assert.equal(
    eligibility({ ...job, baseline: true }, profile, settings, now).ok,
    false,
  );
});
test("reposts require review", () =>
  assert.equal(
    eligibility({ ...job, repost: true }, profile, settings, now).needsInput,
    true,
  ));
test("missing mandatory answers require input; mismatches fail", () => {
  const j = { ...job, requirements: [{ key: "visa", expected: "yes" }] };
  assert.equal(eligibility(j, profile, settings, now).needsInput, true);
  assert.equal(
    eligibility(j, { ...profile, answers: { visa: "no" } }, settings, now).ok,
    false,
  );
});
test("role and location filters exclude mismatches", () => {
  assert.equal(
    eligibility({ ...job, title: "Accountant" }, profile, settings, now).ok,
    false,
  );
  assert.equal(
    eligibility({ ...job, location: "London onsite" }, profile, settings, now)
      .ok,
    false,
  );
});
test("unsupported fact references rejected", () =>
  assert.throws(
    () =>
      validatedFacts(
        {
          score: 90,
          reasons: ["test"],
          gaps: [],
          selectedFactIds: ["invented"],
        },
        profile,
      ),
    /Unsupported/,
  ));
test("unverified and duplicated facts rejected", () => {
  assert.throws(
    () =>
      validatedFacts(
        {
          score: 90,
          reasons: ["test"],
          gaps: [],
          selectedFactIds: ["react", "react"],
        },
        profile,
      ),
    /Duplicate/,
  );
  assert.throws(() =>
    validatedFacts(
      { score: 90, reasons: ["test"], gaps: [], selectedFactIds: ["react"] },
      {
        ...profile,
        facts: profile.facts.map((f) => ({ ...f, verified: false })),
      },
    ),
  );
});
test("malformed model output rejected", () => {
  assert.equal(
    Match.safeParse({ score: 101, reasons: [], selectedFactIds: [] }).success,
    false,
  );
});
test("India midnight controls daily boundary", () => {
  assert.equal(indiaDay(new Date("2026-11-11T18:29:59Z")), "2026-11-11");
  assert.equal(indiaDay(new Date("2026-11-11T18:30:00Z")), "2026-11-12");
});
test("submission cannot be asserted without evidence", () => {
  const app = { ...newApplication(job), stage: "submitting" as const };
  assert.throws(() => transition(app, "submitted", "clicked"), /evidence/);
  const confirmed = {
    ...app,
    evidence: [
      {
        kind: "confirmation" as const,
        reference: "ABC123",
        at: now.toISOString(),
      },
    ],
  };
  assert.equal(
    transition(confirmed, "submitted", "confirmed").stage,
    "submitted",
  );
});
test("invalid state jumps rejected", () =>
  assert.throws(
    () => transition(newApplication(job), "offer", "invented"),
    /Invalid transition/,
  ));
test("manual changes protected from email overwrite", () => {
  const app = {
    ...newApplication(job),
    stage: "submitted" as const,
    manualOverride: true,
  };
  assert.throws(
    () => transition(app, "interview", "email", "email"),
    /Manual status/,
  );
});
test("fixture, pause, low score and uncertified portals block submission", () => {
  const state = initialState();
  const app = {
    ...newApplication(job, true),
    stage: "ready" as const,
    score: 59,
  };
  const reasons = submissionBlockers(state, app, false);
  assert.ok(reasons.includes("Fixture cannot be submitted to a real portal"));
  assert.ok(reasons.includes("Portal submission not verified"));
  assert.ok(reasons.includes("Below match threshold"));
  state.settings.paused = true;
  assert.ok(submissionBlockers(state, app, false).includes("Worker paused"));
});
