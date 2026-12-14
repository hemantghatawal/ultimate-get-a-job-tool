import { z } from "zod";
import type { Job, Source, Profile } from "../../domain/src/index";
export type Capability =
  "verified" | "implemented" | "untested" | "blocked" | "unsupported";
export const platforms = [
  "Greenhouse",
  "Lever",
  "LinkedIn",
  "Naukri",
  "Wellfound",
  "Indeed",
  "Hirist",
  "Glassdoor",
  "Instahyre",
  "Cutshort",
];
export const capabilities = platforms.map((name) => ({
  name,
  discovery: (["Greenhouse", "Lever"].includes(name)
    ? "implemented"
    : "untested") as Capability,
  preparation: (name === "Lever" ? "implemented" : "untested") as Capability,
  submission: (name === "Lever" ? "implemented" : "blocked") as Capability,
  status: "untested" as Capability,
  reason: ["Greenhouse", "Lever"].includes(name)
    ? "Public discovery adapter implemented; actual board and form require verification. Publication time may be unavailable."
    : "Platform access and automation capabilities have not been assessed.",
}));
const Greenhouse = z.object({
  jobs: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      absolute_url: z.url(),
      content: z.string().optional(),
      location: z.object({ name: z.string() }),
      requisition_id: z.string().nullable().optional(),
    }),
  ),
});
const Lever = z.array(
  z.object({
    id: z.string(),
    text: z.string(),
    hostedUrl: z.url(),
    descriptionPlain: z.string().optional(),
    description: z.string().optional(),
    categories: z.object({ location: z.string().optional() }).optional(),
    lists: z
      .array(z.object({ text: z.string(), content: z.string() }))
      .optional(),
  }),
);
export function normalize(
  source: Source,
  input: unknown,
  baseline: boolean,
  now = new Date(),
): Job[] {
  const common = {
    source: source.platform,
    company: source.company,
    firstSeenAt: now.toISOString(),
    postedAt: null,
    timestampConfidence: "unknown" as const,
    baseline,
    repost: false,
    requirements: [],
    requisitionId: null,
  };
  if (source.platform === "Greenhouse")
    return Greenhouse.parse(input).jobs.map((j) => ({
      ...common,
      id: `${source.id}:${j.id}`,
      sourceId: String(j.id),
      title: j.title,
      url: j.absolute_url,
      description: j.content ?? "",
      location: j.location.name,
      requisitionId: j.requisition_id ?? null,
    }));
  return Lever.parse(input).map((j) => ({
    ...common,
    id: `${source.id}:${j.id}`,
    sourceId: j.id,
    title: j.text,
    url: j.hostedUrl,
    description: [
      j.descriptionPlain ?? j.description ?? "",
      ...(j.lists ?? []).map((l) => `${l.text}: ${l.content}`),
    ].join("\n"),
    location: j.categories?.location ?? "Unknown",
  }));
}
export async function discover(source: Source) {
  const url =
    source.platform === "Greenhouse"
      ? `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(source.board)}/jobs?content=true`
      : `https://api.lever.co/v0/postings/${encodeURIComponent(source.board)}?mode=json`;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  });
  if (!response.ok)
    throw Error(`Source returned HTTP ${response.status}; retry after backoff`);
  return normalize(source, await response.json(), !source.baselineAt);
}
export function duplicateKind(
  job: Job,
  existing: Job[],
): "exact" | "ambiguous" | null {
  if (
    existing.some(
      (j) =>
        j.id === job.id ||
        (j.source === job.source &&
          j.sourceId === job.sourceId &&
          j.company.toLowerCase() === job.company.toLowerCase()),
    )
  )
    return "exact";
  if (
    existing.some(
      (j) =>
        j.company.toLowerCase() === job.company.toLowerCase() &&
        ((job.requisitionId && j.requisitionId === job.requisitionId) ||
          (j.title.toLowerCase() === job.title.toLowerCase() &&
            j.location.toLowerCase() === job.location.toLowerCase())),
    )
  )
    return "ambiguous";
  return null;
}
export type Prepared = {
  screenshot: string;
  fingerprint: string;
  missing: string[];
  answers: Record<string, string>;
  submissionVerified: boolean;
};
export interface ApplicationAdapter {
  name: string;
  prepare(
    job: Job,
    profile: Profile,
    resumePath: string,
    outputDir: string,
  ): Promise<Prepared>;
  submit(): Promise<{ confirmation: string }>;
}
