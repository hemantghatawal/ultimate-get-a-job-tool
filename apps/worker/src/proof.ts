import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { Profile, type Job } from "../../../packages/domain/src/index";
import { interpret } from "./codex";
import { renderResume } from "../../../packages/resumes/src/index";
const profile = Profile.parse(
  JSON.parse(await readFile("fixtures/profile.json", "utf8")),
);
const job: Job = {
  id: "proof",
  source: "Fixture",
  sourceId: "proof",
  company: "Controlled fixture",
  title: "Frontend Engineer",
  location: "Remote",
  url: "https://example.test/proof",
  description:
    "Develop accessible React interfaces using TypeScript. Test critical workflows and investigate rendering performance.",
  postedAt: new Date().toISOString(),
  firstSeenAt: new Date().toISOString(),
  timestampConfidence: "verified",
  baseline: false,
  repost: false,
  requisitionId: null,
  requirements: [],
};
try {
  const match = await interpret(job, profile);
  const directory = path.resolve(".runtime/proof");
  await mkdir(directory, { recursive: true });
  const resume = await renderResume(profile, match, directory);
  await writeFile(
    path.join(directory, "result.json"),
    JSON.stringify({ at: new Date().toISOString(), match, resume }, null, 2),
    { mode: 0o600 },
  );
  console.log(
    `Subscription proof passed. Score ${match.score}; ${resume.pages} PDF page(s). Evidence: .runtime/proof/result.json`,
  );
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
