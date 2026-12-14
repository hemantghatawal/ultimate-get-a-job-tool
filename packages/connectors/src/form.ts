import { createHash } from "node:crypto";
import type { Page } from "playwright";
import type { Profile } from "../../domain/src/index";
/** Guard every non-read request before navigation, including auto-submit and upload requests. */
export async function guardDryRun(page: Page) {
  await page.route("**/*", async (route) => {
    if (!["GET", "HEAD"].includes(route.request().method()))
      return route.abort();
    return route.continue();
  });
}
export async function fillKnownFields(
  page: Page,
  profile: Profile,
  resumePath: string,
) {
  const missing: string[] = [];
  const answers: Record<string, string> = {};
  for (const [name, value] of [
    ["name", profile.name],
    ["email", profile.email],
    ["phone", profile.phone],
  ]) {
    const field = page.locator(`input[name="${name}"]`);
    if ((await field.count()) === 1) {
      await field.fill(value);
      answers[name] = value;
    } else missing.push(`Expected ${name} field not found`);
  }
  const upload = page.locator("input[type=file]");
  if ((await upload.count()) === 1) await upload.setInputFiles(resumePath);
  else missing.push("Resume upload could not be identified");
  // Only exact, explicitly approved field names; never infer consent or screening answers.
  for (const field of await page
    .locator("input[name],textarea[name],select[name]")
    .all()) {
    const name = await field.getAttribute("name");
    if (!name || answers[name] || !Object.hasOwn(profile.answers, name))
      continue;
    const type = await field.getAttribute("type");
    if (
      [
        "hidden",
        "file",
        "checkbox",
        "radio",
        "submit",
        "button",
        "password",
      ].includes(type ?? "")
    )
      continue;
    if (!(await field.isVisible()) || !(await field.isEnabled())) continue;
    const value = profile.answers[name];
    if ((await field.evaluate((el) => el.tagName)) === "SELECT")
      await field.selectOption({ label: value });
    else await field.fill(value);
    answers[name] = value;
  }
  const required = await page
    .locator(
      "input[required],textarea[required],select[required],[aria-required=true]",
    )
    .evaluateAll((els) =>
      els
        .filter((el) => {
          const e = el as HTMLInputElement;
          return e.type === "checkbox" || e.type === "radio"
            ? !e.checked
            : !e.value;
        })
        .map(
          (el) =>
            el.getAttribute("name") ||
            el.getAttribute("aria-label") ||
            "Unnamed required field",
        ),
    );
  missing.push(...required);
  if (
    await page
      .locator('iframe[src*="captcha"],.g-recaptcha,[data-sitekey]')
      .count()
  )
    missing.push("CAPTCHA requires your input");
  return { missing: [...new Set(missing)], answers };
}

export async function formFingerprint(page: Page) {
  const fields = await page
    .locator("input:not([type=hidden]),textarea,select,button[type=submit]")
    .evaluateAll((els) =>
      els.map((el) => ({
        tag: el.tagName,
        name: el.getAttribute("name"),
        type: el.getAttribute("type"),
        required:
          el.hasAttribute("required") ||
          el.getAttribute("aria-required") === "true",
        label: el.getAttribute("aria-label"),
        question: Array.from((el as HTMLInputElement).labels ?? []).map(
          (label) => label.textContent?.trim(),
        ),
        text: el.tagName === "BUTTON" ? el.textContent?.trim() : undefined,
        options:
          el.tagName === "SELECT"
            ? Array.from((el as HTMLSelectElement).options).map((o) => ({
                value: o.value,
                text: o.text,
              }))
            : undefined,
      })),
    );
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}
