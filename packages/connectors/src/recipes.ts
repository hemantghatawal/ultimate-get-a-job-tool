import { z } from "zod";
import type { Application } from "../../domain/src/index";
export const PortalRecipe = z.object({
  id: z.uuid(),
  owner_id: z.uuid(),
  source_key: z.string(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  submit_selector: z.string().min(1).max(300),
  confirmation_selector: z.string().min(1).max(300),
  confirmation_text: z.string().min(10).max(500),
  reviewed_application_id: z.uuid(),
  verified_at: z.iso.datetime(),
  expires_at: z.iso.datetime(),
  revoked: z.boolean().default(false),
});
export type PortalRecipe = z.infer<typeof PortalRecipe>;
export function sourceKey(url: string) {
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    !["jobs.lever.co", "jobs.eu.lever.co"].includes(parsed.hostname)
  )
    throw Error(
      "Live browser recipes currently support official Lever forms only",
    );
  const company = parsed.pathname.split("/").filter(Boolean)[0];
  if (
    !company ||
    !/^[a-zA-Z0-9_-]+$/.test(company) ||
    parsed.port ||
    parsed.username ||
    parsed.password
  )
    throw Error("Employer board is missing");
  return `${parsed.hostname}/${company}`;
}
export function matchingRecipe(
  app: Application,
  recipes: PortalRecipe[],
  now = new Date(),
) {
  if (!app.preparation || app.fixture) return undefined;
  let key;
  try {
    key = sourceKey(app.job.url);
  } catch {
    return undefined;
  }
  return recipes.find(
    (r) =>
      !r.revoked &&
      r.source_key === key &&
      r.fingerprint === app.preparation!.fingerprint &&
      Date.parse(r.expires_at) > now.getTime(),
  );
}
