import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  Profile,
  newApplication,
  transition,
  type Job,
  initialState,
} from "../../../packages/domain/src/index";
import { rootDir, updateLocal } from "../../../packages/database/src/local";
import { renderResume } from "../../../packages/resumes/src/index";
export async function runDemo() {
  const profile = Profile.parse(
    JSON.parse(
      await readFile(path.join(rootDir(), "fixtures/profile.json"), "utf8"),
    ),
  );
  const now = new Date();
  const job: Job = {
    id: "fixture:frontend-001",
    source: "Fixture",
    sourceId: "frontend-001",
    company: "Example Studio (fixture)",
    title: "Frontend Engineer",
    location: "Remote · India",
    url: "https://example.test/jobs/frontend-001",
    description:
      "Build accessible React and TypeScript interfaces. This is a controlled fixture, not a real opening.",
    postedAt: new Date(now.getTime() - 3600000).toISOString(),
    firstSeenAt: now.toISOString(),
    timestampConfidence: "verified",
    baseline: false,
    repost: false,
    requisitionId: "DEMO-001",
    requirements: [],
  };
  const match = {
    score: 82,
    reasons: [
      "Fixture score: React and TypeScript experience align",
      "Verified accessibility achievement selected",
    ],
    gaps: ["No production job was scored"],
    selectedFactIds: ["react", "typescript"],
  };
  const app = newApplication(job, true);
  let current = transition(app, "eligible", "Controlled eligibility check");
  current = transition(
    current,
    "preparing",
    "Using deterministic fixture match; Codex was not called",
  );
  const resume = await renderResume(
    profile,
    match,
    path.join(rootDir(), ".runtime/artifacts", app.id),
  );
  current = {
    ...current,
    score: match.score,
    reasons: match.reasons,
    resumePath: resume.file,
    answers: { name: profile.name, email: profile.email },
    nextAction:
      "Inspect the fixture resume. No external application was submitted.",
  };
  current = transition(current, "ready", "Fixture resume prepared");
  await updateLocal((s) => ({
    ...s,
    applications: [
      current,
      ...s.applications.filter((a) => a.job.id !== job.id),
    ],
    worker: {
      lastHeartbeat: new Date().toISOString(),
      status: "Fixture pipeline completed",
    },
  }));
  return current;
}
if (process.argv[1]?.endsWith("/demo.ts"))
  runDemo()
    .then((a) => console.log(`Fixture ready: ${a.id}. No real submission.`))
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
