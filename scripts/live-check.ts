import { chromium } from "playwright";
import { mkdtemp, readFile, rm, access } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import {
  initialState,
  newApplication,
  Profile,
  Job,
} from "../packages/domain/src/index";
import { renderResume } from "../packages/resumes/src/index";
import { formFingerprint } from "../packages/connectors/src/form";
import { BrowserSubmissionAdapter } from "../packages/connectors/src/live";
import {
  PortalRecipe,
  matchingRecipe,
} from "../packages/connectors/src/recipes";
const directory = await mkdtemp(path.join(os.tmpdir(), "live-check-"));
const profile = Profile.parse(
  JSON.parse(await readFile("fixtures/profile.json", "utf8")),
);
const pdf = await renderResume(
  profile,
  { score: 80, reasons: ["test"], gaps: [], selectedFactIds: ["react"] },
  directory,
);
let executablePath: string | undefined;
try {
  await access("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
  executablePath =
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
} catch {}
const html =
  '<form method="post"><label>Name<input name="name" required></label><label>Email<input name="email" required></label><label>Phone<input name="phone" required></label><label>Resume<input type="file" required></label><label>Work authorization<input name="work_authorization" required></label><button type="submit">Submit</button></form>';
let submissions = 0;
const launch = async () => {
  const browser = await chromium.launch({ headless: true, executablePath });
  const context = await browser.newContext();
  await context.route("**/*", async (route) => {
    if (route.request().method() === "POST") {
      submissions++;
      await route.fulfill({
        contentType: "text/html",
        body: '<h1 id="confirmation">Application received successfully</h1>',
      });
    } else await route.fulfill({ contentType: "text/html", body: html });
  });
  // Adapter creates its own page; return a page from the controlled context. No network reaches an employer.
  browser.newPage = async () => context.newPage();
  return browser;
};
const seed = await launch();
const page = await seed.newPage();
await page.goto("https://jobs.lever.co/example/job/apply");
const fingerprint = await formFingerprint(page);
await seed.close();
const now = new Date().toISOString();
const app = {
  ...newApplication(
    Job.parse({
      id: "test",
      source: "Lever",
      sourceId: "test",
      company: "Example",
      title: "Frontend Engineer",
      location: "Remote",
      url: "https://jobs.lever.co/example/job",
      description: "test",
      postedAt: now,
      firstSeenAt: now,
      timestampConfidence: "verified",
      baseline: false,
      repost: false,
      requisitionId: null,
      requirements: [],
    }),
  ),
  fixture: false,
  preparation: {
    fingerprint,
    profileFingerprint: "test",
    preparedAt: now,
    missing: [],
    reviewedAt: now,
    screenshotPath: "test",
  },
};
const recipe = PortalRecipe.parse({
  id: crypto.randomUUID(),
  owner_id: crypto.randomUUID(),
  source_key: "jobs.lever.co/example",
  fingerprint,
  submit_selector: "button[type=submit]",
  confirmation_selector: "#confirmation",
  confirmation_text: "Application received successfully",
  reviewed_application_id: app.id,
  verified_at: now,
  expires_at: new Date(Date.now() + 86400000).toISOString(),
});
const adapter = new BrowserSubmissionAdapter(
  recipe,
  pdf.file,
  directory,
  launch,
);
try {
  assert.ok(matchingRecipe(app, [recipe]));
  assert.equal(matchingRecipe(app, [{ ...recipe, revoked: true }]), undefined);
  assert.equal(
    matchingRecipe(
      { ...app, job: { ...app.job, url: "https://jobs.lever.co/other/job" } },
      [recipe],
    ),
    undefined,
  );
  const prepared = await adapter.prepare(app, { ...initialState(), profile });
  assert.equal(prepared.answers.work_authorization, "India");
  assert.equal(submissions, 0);
  const evidence = await adapter.submit(app, prepared);
  assert.equal(evidence?.kind, "confirmation");
  assert.equal(submissions, 1);
  assert.deepEqual(await adapter.reconcile(app), evidence);
  assert.equal(submissions, 1);
  const changedRecipe = { ...recipe, fingerprint: "b".repeat(64) };
  const changed = new BrowserSubmissionAdapter(
    changedRecipe,
    pdf.file,
    directory,
    launch,
  );
  try {
    await assert.rejects(
      changed.prepare(
        {
          ...app,
          preparation: {
            ...app.preparation,
            fingerprint: changedRecipe.fingerprint,
          },
        },
        { ...initialState(), profile },
      ),
      /form changed/,
    );
  } finally {
    await changed.close();
  }
  assert.equal(submissions, 1);
  console.log(
    "Controlled live browser checks passed: approved answers, employer scoping, revocation, no preparation submission, one submit, confirmation and receipt recovery.",
  );
} finally {
  await adapter.close();
  await rm(directory, { recursive: true, force: true });
}
