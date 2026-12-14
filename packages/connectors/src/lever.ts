import { chromium } from "playwright";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import type { Job, Profile } from "../../domain/src/index";
import type { Prepared } from "./index";
import { guardDryRun, fillKnownFields, formFingerprint } from "./form";
// Dry-run only until a particular employer flow has been reviewed and certified.
export async function prepareLever(
  job: Job,
  profile: Profile,
  resumePath: string,
  outputDir: string,
): Promise<Prepared> {
  const url = new URL(job.url);
  if (
    !["jobs.lever.co", "jobs.eu.lever.co"].includes(url.hostname) ||
    url.protocol !== "https:"
  )
    throw Error("Only official Lever hosted forms are supported");
  await mkdir(outputDir, { recursive: true, mode: 0o700 });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await guardDryRun(page);
    await page.goto(job.url.replace(/\/$/, "") + "/apply", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    const fields = await fillKnownFields(page, profile, resumePath);
    const screenshot = path.join(outputDir, "prepared.png");
    await page.screenshot({ path: screenshot, fullPage: true });
    return {
      screenshot,
      fingerprint: await formFingerprint(page),
      ...fields,
      submissionVerified: false,
    };
  } finally {
    await browser.close();
  }
}
