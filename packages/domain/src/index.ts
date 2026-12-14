import { z } from "zod";
export const Mode = z.enum(["fixture", "dry-run", "live"]);
export const Stage = z.enum([
  "discovered",
  "eligible",
  "preparing",
  "ready",
  "submitting",
  "submitted",
  "needs_input",
  "skipped",
  "failed",
  "submission_uncertain",
  "replied",
  "interview",
  "rejected",
  "offer",
  "withdrawn",
]);
export type Stage = z.infer<typeof Stage>;
export const Settings = z.object({
  threshold: z.number().int().min(0).max(100).default(60),
  freshnessHours: z.number().min(1).max(168).default(24),
  dailyLimit: z.number().int().min(1).max(100).default(25),
  paused: z.boolean().default(false),
  liveEnabled: z.boolean().default(false),
  timezone: z.literal("Asia/Kolkata").default("Asia/Kolkata"),
});
export type Settings = z.infer<typeof Settings>;
export const Fact = z.object({
  id: z.string().min(1),
  text: z.string().min(1).max(2000),
  verified: z.boolean(),
});
export const Profile = z.object({
  name: z.string(),
  email: z.string(),
  phone: z.string(),
  baseResume: z.string(),
  targetRoles: z.array(z.string().trim().min(1)),
  locations: z.array(z.string().trim().min(1)),
  seniority: z.string(),
  salary: z.string(),
  workAuthorization: z.string(),
  noticePeriod: z.string(),
  facts: z.array(Fact),
  answers: z.record(z.string(), z.string()),
});
export type Profile = z.infer<typeof Profile>;
export const emptyProfile: Profile = {
  name: "",
  email: "",
  phone: "",
  baseResume: "",
  targetRoles: [],
  locations: [],
  seniority: "",
  salary: "",
  workAuthorization: "",
  noticePeriod: "",
  facts: [],
  answers: {},
};
export const Job = z.object({
  id: z.string(),
  source: z.string(),
  sourceId: z.string(),
  company: z.string(),
  title: z.string(),
  location: z.string(),
  url: z.url(),
  description: z.string(),
  postedAt: z.iso.datetime().nullable(),
  firstSeenAt: z.iso.datetime(),
  timestampConfidence: z.enum(["verified", "unknown"]),
  baseline: z.boolean(),
  repost: z.boolean(),
  requisitionId: z.string().nullable(),
  requirements: z
    .array(z.object({ key: z.string(), expected: z.string() }))
    .default([]),
});
export type Job = z.infer<typeof Job>;
// Content is extractive in v1: model selects and orders verified facts. No unverified paraphrases.
export const Match = z.object({
  score: z.number().int().min(0).max(100),
  reasons: z.array(z.string()).min(1).max(12),
  gaps: z.array(z.string()).max(12),
  selectedFactIds: z.array(z.string()).min(1).max(30),
});
export type Match = z.infer<typeof Match>;
export const Evidence = z.object({
  kind: z.enum(["confirmation", "email", "screenshot", "fixture"]),
  reference: z.string().min(1),
  at: z.iso.datetime(),
});
export const Application = z.object({
  id: z.string(),
  job: Job,
  stage: Stage,
  score: z.number().nullable(),
  reasons: z.array(z.string()),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  submittedAt: z.iso.datetime().nullable(),
  resumePath: z.string().nullable(),
  preparation: z
    .object({
      screenshotPath: z.string(),
      fingerprint: z.string(),
      profileFingerprint: z.string(),
      preparedAt: z.iso.datetime(),
      missing: z.array(z.string()),
      reviewedAt: z.iso.datetime().nullable(),
    })
    .nullable()
    .default(null),
  answers: z.record(z.string(), z.string()),
  evidence: z.array(Evidence),
  timeline: z.array(
    z.object({
      at: z.iso.datetime(),
      stage: Stage,
      note: z.string(),
      actor: z.enum(["worker", "user", "email"]),
    }),
  ),
  nextAction: z.string(),
  fixture: z.boolean(),
  manualOverride: z.boolean().default(false),
});
export type Application = z.infer<typeof Application>;
export const Source = z.object({
  id: z.uuid(),
  platform: z.enum(["Greenhouse", "Lever"]),
  board: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  company: z.string().min(1),
  enabled: z.boolean(),
  baselineAt: z.string().nullable(),
  lastCheckedAt: z.string().nullable(),
  error: z.string().nullable(),
});
export type Source = z.infer<typeof Source>;
export const Snapshot = z.object({
  version: z.literal(1),
  mode: Mode,
  settings: Settings,
  profile: Profile,
  sources: z.array(Source),
  applications: z.array(Application),
  worker: z.object({
    lastHeartbeat: z.string().nullable(),
    status: z.string(),
  }),
  dryRunReviewed: z.boolean(),
});
export type Snapshot = z.infer<typeof Snapshot>;
export function initialState(): Snapshot {
  return {
    version: 1,
    mode: "fixture",
    settings: Settings.parse({}),
    profile: emptyProfile,
    sources: [],
    applications: [],
    worker: { lastHeartbeat: null, status: "Not started" },
    dryRunReviewed: false,
  };
}
export function profileIssues(p: Profile): string[] {
  const issues: string[] = [];
  for (const k of [
    "name",
    "phone",
    "baseResume",
    "seniority",
    "salary",
    "workAuthorization",
    "noticePeriod",
  ] as const)
    if (!p[k].trim()) issues.push(k);
  if (!z.email().safeParse(p.email).success) issues.push("valid email");
  if (!p.targetRoles.length) issues.push("target roles");
  if (!p.locations.length) issues.push("locations");
  if (!p.facts.some((f) => f.verified)) issues.push("verified achievements");
  if (new Set(p.facts.map((f) => f.id)).size !== p.facts.length)
    issues.push("unique fact IDs");
  return issues;
}
export function eligibility(
  job: Job,
  p: Profile,
  s: Settings,
  now = new Date(),
): { ok: boolean; reason: string; needsInput?: boolean } {
  if (job.baseline)
    return { ok: false, reason: "Existing listing at source connection" };
  if (job.repost)
    return {
      ok: false,
      reason: "Possible repost requires review",
      needsInput: true,
    };
  if (!job.postedAt || job.timestampConfidence !== "verified")
    return {
      ok: false,
      reason: "Publication time is not verified",
      needsInput: true,
    };
  const age = now.getTime() - Date.parse(job.postedAt);
  if (age < 0 || age > s.freshnessHours * 3600000)
    return { ok: false, reason: "Outside freshness window" };
  if (!p.targetRoles.length || !p.locations.length)
    return {
      ok: false,
      reason: "Complete role and location preferences",
      needsInput: true,
    };
  if (
    !p.targetRoles.some((r) =>
      job.title.toLowerCase().includes(r.toLowerCase()),
    )
  )
    return { ok: false, reason: "Role outside preferences" };
  if (
    !p.locations.some((l) =>
      job.location.toLowerCase().includes(l.toLowerCase()),
    )
  )
    return { ok: false, reason: "Location outside preferences" };
  for (const r of job.requirements) {
    const answer = p.answers[r.key];
    if (!answer)
      return {
        ok: false,
        reason: `Missing required answer: ${r.key}`,
        needsInput: true,
      };
    if (answer.toLowerCase() !== r.expected.toLowerCase())
      return { ok: false, reason: `Requirement mismatch: ${r.key}` };
  }
  return { ok: true, reason: "Eligible for matching" };
}
export function validatedFacts(match: Match, p: Profile) {
  const ids = new Set(match.selectedFactIds);
  if (ids.size !== match.selectedFactIds.length)
    throw Error("Duplicate fact selection");
  return match.selectedFactIds.map((id) => {
    const f = p.facts.find((f) => f.id === id && f.verified);
    if (!f) throw Error(`Unsupported claim reference: ${id}`);
    return f;
  });
}
export function indiaDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
const transitions: Partial<Record<Stage, Stage[]>> = {
  discovered: ["eligible", "needs_input", "skipped"],
  eligible: ["preparing", "skipped", "needs_input"],
  preparing: ["ready", "failed", "needs_input", "skipped"],
  ready: ["submitting", "needs_input", "skipped"],
  submitting: ["submitted", "submission_uncertain", "failed"],
  submission_uncertain: ["submitted", "needs_input"],
  submitted: ["replied", "interview", "rejected", "offer", "withdrawn"],
  replied: ["interview", "rejected", "offer", "withdrawn"],
  interview: ["rejected", "offer", "withdrawn"],
  needs_input: ["discovered", "ready", "skipped"],
  failed: ["preparing", "needs_input"],
};
export function transition(
  app: Application,
  stage: Stage,
  note: string,
  actor: "worker" | "user" | "email" = "worker",
  now = new Date(),
): Application {
  if (stage !== app.stage && !transitions[app.stage]?.includes(stage))
    throw Error(`Invalid transition ${app.stage} → ${stage}`);
  if (
    stage === "submitted" &&
    !app.evidence.some(
      (e) =>
        e.kind === "confirmation" ||
        e.kind === "email" ||
        (app.fixture && e.kind === "fixture"),
    )
  )
    throw Error("Confirmation evidence required");
  if (actor === "email" && app.manualOverride)
    throw Error("Manual status protected; review email evidence");
  return {
    ...app,
    stage,
    updatedAt: now.toISOString(),
    submittedAt:
      stage === "submitted"
        ? (app.submittedAt ?? now.toISOString())
        : app.submittedAt,
    manualOverride: actor === "user" || app.manualOverride,
    timeline: [...app.timeline, { at: now.toISOString(), stage, note, actor }],
  };
}
export function newApplication(job: Job, fixture = false): Application {
  const at = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    job,
    stage: "discovered",
    score: null,
    reasons: [],
    createdAt: at,
    updatedAt: at,
    submittedAt: null,
    resumePath: null,
    preparation: null,
    answers: {},
    evidence: [],
    timeline: [
      {
        at,
        stage: "discovered",
        note: fixture ? "Controlled fixture discovered" : "Job discovered",
        actor: "worker",
      },
    ],
    nextAction: "Evaluate eligibility",
    fixture,
    manualOverride: false,
  };
}
export function submissionBlockers(
  state: Snapshot,
  app: Application,
  verified: boolean,
) {
  const issues = profileIssues(state.profile);
  if (state.mode !== "live" || !state.settings.liveEnabled)
    issues.push("Live mode disabled");
  if (state.settings.paused) issues.push("Worker paused");
  if (!state.dryRunReviewed) issues.push("Dry run not reviewed");
  if (!verified) issues.push("Portal submission not verified");
  if (app.fixture) issues.push("Fixture cannot be submitted to a real portal");
  if (app.stage !== "ready") issues.push("Application not ready");
  if (app.score === null || app.score < state.settings.threshold)
    issues.push("Below match threshold");
  const e = eligibility(app.job, state.profile, state.settings);
  if (!e.ok) issues.push(e.reason);
  return issues;
}
