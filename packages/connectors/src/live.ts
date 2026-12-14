import { chromium, type Browser, type Page } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Application, Snapshot } from "../../domain/src/index";
import { fillKnownFields, formFingerprint } from "./form";
import { matchingRecipe, type PortalRecipe } from "./recipes";
export type LiveConfirmation = {
  kind: "confirmation";
  reference: string;
  at: string;
};
/** Construct only after owner approval of an employer-specific recipe. No model-driven clicks. */
export class BrowserSubmissionAdapter {
  private browser: Browser | null = null;
  private page: Page | null = null;
  private allowMutation = false;
  constructor(
    private recipe: PortalRecipe,
    private resumePath: string,
    private directory: string,
    private launchBrowser: () => Promise<Browser> = () =>
      chromium.launch({ headless: true }),
  ) {}
  async verifiedFor(app: Application) {
    return Boolean(matchingRecipe(app, [this.recipe]));
  }
  async prepare(app: Application, state: Snapshot) {
    if (!(await this.verifiedFor(app)))
      throw Error("No matching current form recipe");
    this.browser = await this.launchBrowser();
    this.page = await this.browser.newPage();
    await this.page.route("**/*", async (route) => {
      if (
        !["GET", "HEAD"].includes(route.request().method()) &&
        !this.allowMutation
      )
        return route.abort();
      return route.fallback();
    });
    const url = app.job.url.replace(/\/$/, "");
    await this.page.goto(url.endsWith("/apply") ? url : url + "/apply", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    const fingerprint = await formFingerprint(this.page);
    if (fingerprint !== this.recipe.fingerprint)
      throw Error("Employer form changed; repeat dry-run review");
    const prepared = await fillKnownFields(
      this.page,
      state.profile,
      this.resumePath,
    );
    if (prepared.missing.length)
      throw Error("Missing required fields or challenge");
    const button = this.page.locator(this.recipe.submit_selector);
    if (
      (await button.count()) !== 1 ||
      !(await button.isVisible()) ||
      !(await button.isEnabled())
    )
      throw Error("Reviewed submit control is unavailable");
    // The confirmation must not already exist before the click.
    const confirmation = this.page.locator(this.recipe.confirmation_selector);
    if (
      (await confirmation.count()) > 0 &&
      (await confirmation.first().isVisible())
    )
      throw Error("Confirmation selector matches before submission");
    return { fingerprint, answers: prepared.answers };
  }
  async submit(
    app: Application,
    prepared: { fingerprint: string; answers: Record<string, string> },
  ): Promise<LiveConfirmation | null> {
    if (!this.page || prepared.fingerprint !== this.recipe.fingerprint)
      throw Error("Prepared session missing");
    if ((await formFingerprint(this.page)) !== prepared.fingerprint)
      throw Error("Form changed before submission");
    this.allowMutation = true;
    await this.page
      .locator(this.recipe.submit_selector)
      .click({ timeout: 15000 });
    const confirmation = this.page.locator(this.recipe.confirmation_selector);
    await confirmation.waitFor({ state: "visible", timeout: 30000 });
    if (
      !(await confirmation.innerText()).includes(this.recipe.confirmation_text)
    )
      return null;
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const screenshot = path.join(this.directory, "confirmation.png");
    await this.page.screenshot({ path: screenshot, fullPage: true });
    const evidence: LiveConfirmation = {
      kind: "confirmation",
      reference: `${app.id}:confirmed:${new Date().toISOString()}`,
      at: new Date().toISOString(),
    };
    await writeFile(
      path.join(this.directory, "confirmation.json"),
      JSON.stringify({
        applicationId: app.id,
        recipeId: this.recipe.id,
        evidence,
        screenshot,
      }),
      { mode: 0o600, flag: "wx" },
    );
    return evidence;
  }
  async reconcile(app: Application): Promise<LiveConfirmation | null> {
    try {
      const saved = JSON.parse(
        await readFile(path.join(this.directory, "confirmation.json"), "utf8"),
      );
      if (
        saved.applicationId === app.id &&
        saved.evidence?.kind === "confirmation"
      )
        return saved.evidence;
      return null;
    } catch {
      return null;
    }
  }
  async close() {
    await this.browser?.close();
    this.browser = null;
    this.page = null;
    this.allowMutation = false;
  }
}
