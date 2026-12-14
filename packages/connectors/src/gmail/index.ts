import { z } from "zod";
import type { Application, Stage } from "../../../domain/src/index";
export const Mail = z.object({
  id: z.string(),
  threadId: z.string(),
  subject: z.string(),
  from: z.string(),
  text: z.string(),
  receivedAt: z.iso.datetime(),
});
export type Mail = z.infer<typeof Mail>;
export type Association = {
  applicationId: string | null;
  confidence: "exact" | "ambiguous" | "none";
  suggestedStage: Stage | null;
  reason: string;
};
export function associate(
  mail: Mail,
  applications: Application[],
  knownThreads: Record<string, string> = {},
): Association {
  const text = (
    mail.subject +
    "\n" +
    mail.text.split(/\nOn .+wrote:|\n> /)[0]
  ).toLowerCase();
  const exactUrls = new Set(
    (text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? []).map((value) =>
      value.replace(/[.,;]+$/, "").replace(/\/$/, ""),
    ),
  );
  const known = knownThreads[mail.threadId];
  const candidates = applications.filter(
    (a) =>
      !a.fixture &&
      (a.id === known ||
        exactUrls.has(a.job.url.toLowerCase().replace(/\/$/, "")) ||
        a.evidence.some(
          (e) =>
            e.kind === "confirmation" &&
            e.reference.length >= 10 &&
            text.includes(e.reference.toLowerCase()),
        )),
  );
  if (candidates.length !== 1)
    return {
      applicationId: null,
      confidence: candidates.length ? "ambiguous" : "none",
      suggestedStage: null,
      reason: candidates.length
        ? "Multiple applications match this message"
        : "No exact job link, confirmation reference, or previously linked thread",
    };
  const app = candidates[0];
  let stage: Stage | null = null;
  if (
    /we (?:will|are) not (?:be )?moving forward|your application was unsuccessful/.test(
      text,
    )
  )
    stage = "rejected";
  else if (
    /invite you to (?:an?|the) interview|schedule (?:an?|your) interview/.test(
      text,
    )
  )
    stage = "interview";
  else if (/pleased to offer you (?:the|a) (?:position|role)/.test(text))
    stage = "offer";
  else if (
    /we have received your application|thank you for applying/.test(text)
  )
    stage = "submitted";
  return {
    applicationId: app.id,
    confidence: "exact",
    suggestedStage: app.manualOverride ? null : stage,
    reason: app.manualOverride
      ? "Manual status protected; review message"
      : stage
        ? "Exact association and explicit status phrase"
        : "Exact association; status requires review",
  };
}
export type GmailPart = {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
};
export function plainText(part: GmailPart): string {
  if (part.mimeType === "text/plain" && part.body?.data)
    return Buffer.from(part.body.data, "base64url").toString("utf8");
  return (part.parts ?? []).map(plainText).join("\n");
}
export function normalizeMail(raw: any): Mail {
  const headers = raw.payload?.headers ?? [];
  const header = (name: string) =>
    headers.find((h: any) => h.name.toLowerCase() === name)?.value ?? "";
  return Mail.parse({
    id: raw.id,
    threadId: raw.threadId,
    subject: header("subject"),
    from: header("from"),
    text: plainText(raw.payload ?? {}) || raw.snippet || "",
    receivedAt: new Date(Number(raw.internalDate)).toISOString(),
  });
}
