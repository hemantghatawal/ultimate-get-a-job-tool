import { createServer } from "node:http";
import { readFile, mkdtemp, rm, access } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Profile } from "../packages/domain/src/index";
import { renderResume } from "../packages/resumes/src/index";
import { guardDryRun, fillKnownFields } from "../packages/connectors/src/form";
let submissions = 0;
const server = createServer((req, res) => {
  if (req.method === "POST") {
    submissions++;
    res.end("submitted");
    return;
  }
  res.setHeader("Content-Type", "text/html");
  res.end(
    '<form action="/submit" method="POST"><label>Name<input name="name" required></label><label>Email<input name="email" required></label><label>Phone<input name="phone" required></label><label>Resume<input type="file" required></label><label>Unknown question<input name="work_authorization" required></label><button>Submit application</button></form><script>document.querySelector("input[name=email]").addEventListener("change",()=>fetch("/autosave",{method:"POST",body:"fixture"}).catch(()=>{}))</script>',
  );
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address() as { port: number };
const directory = await mkdtemp(path.join(os.tmpdir(), "form-check-"));
const profile = Profile.parse(
  JSON.parse(await readFile("fixtures/profile.json", "utf8")),
);
profile.answers = {};
const pdf = await renderResume(
  profile,
  { score: 80, reasons: ["test"], gaps: [], selectedFactIds: ["react"] },
  directory,
);
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let executablePath;
try {
  await access(chrome);
  executablePath = chrome;
} catch {}
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage();
  await guardDryRun(page);
  await page.goto(`http://127.0.0.1:${address.port}`);
  const result = await fillKnownFields(page, profile, pdf.file);
  assert.equal(
    await page.locator("input[name=name]").inputValue(),
    profile.name,
  );
  assert.equal(
    await page
      .locator("input[type=file]")
      .evaluate((e: HTMLInputElement) => e.files?.length),
    1,
  );
  assert.ok(result.missing.includes("work_authorization"));
  assert.equal(submissions, 0);
  await page.locator("input[name=work_authorization]").fill("India");
  await page.getByRole("button", { name: "Submit application" }).click();
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  assert.equal(submissions, 0, "Dry run must block even an accidental submit");
  console.log(
    "Controlled browser check passed: known fields, upload, unknown required answer, autosave blocked, accidental submit blocked.",
  );
} finally {
  await browser.close();
  server.close();
  await rm(directory, { recursive: true, force: true });
}
