import type { Job } from "../../domain/src/index";
const hosts = new Set([
  "jobs.lever.co",
  "jobs.eu.lever.co",
  "boards.greenhouse.io",
  "job-boards.greenhouse.io",
  "boards.eu.greenhouse.io",
  "job-boards.eu.greenhouse.io",
]);
/** Only accept a JobPosting explicitly identifying this job; never substitute modified dates. */
export function publicationDate(html: string, job: Job): string | null {
  const candidates: unknown[] = [];
  for (const m of html.matchAll(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const value = JSON.parse(m[1]);
      const objects = Array.isArray(value)
        ? value
        : (value["@graph"] ?? [value]);
      candidates.push(...objects);
    } catch {
      /* malformed structured data remains unknown */
    }
  }
  const dates = new Set<string>();
  for (const value of candidates) {
    if (!value || typeof value !== "object") continue;
    const v = value as Record<string, unknown>;
    if (
      v["@type"] !== "JobPosting" ||
      v.title !== job.title ||
      typeof v.datePosted !== "string"
    )
      continue;
    let same = false;
    try {
      same =
        typeof v.url === "string" &&
        new URL(v.url).origin + new URL(v.url).pathname ===
          new URL(job.url).origin + new URL(job.url).pathname;
    } catch {}
    if (!same) continue;
    // An explicit timezone or date-only ISO value is required; date-only is conservatively UTC midnight.
    if (
      !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(
        v.datePosted,
      )
    )
      continue;
    const time = Date.parse(v.datePosted);
    if (Number.isFinite(time)) dates.add(new Date(time).toISOString());
  }
  return dates.size === 1 ? [...dates][0] : null;
}
export async function enrichPublication(job: Job): Promise<Job> {
  const url = new URL(job.url);
  if (url.protocol !== "https:" || !hosts.has(url.hostname)) return job;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (!response.ok) return job;
    const body = await response.text();
    if (body.length > 3_000_000) return job;
    const postedAt = publicationDate(body, job);
    return postedAt
      ? { ...job, postedAt, timestampConfidence: "verified" }
      : job;
  } catch {
    return job;
  }
}
