import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { rootDir } from "../../../packages/database/src/local";
import {
  checked,
  loadState,
  saveApplication,
} from "../../../packages/database/src/index";
import {
  associate,
  normalizeMail,
} from "../../../packages/connectors/src/gmail/index";
import { transition } from "../../../packages/domain/src/index";
export type GmailTokens = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
};
const tokenPath = () => path.join(rootDir(), ".runtime/gmail.json");
export async function saveGmailTokens(tokens: GmailTokens) {
  await mkdir(path.dirname(tokenPath()), { recursive: true, mode: 0o700 });
  const tmp = tokenPath() + ".tmp";
  await writeFile(tmp, JSON.stringify(tokens), { mode: 0o600 });
  await rename(tmp, tokenPath());
}
async function accessToken() {
  let tokens: GmailTokens;
  try {
    tokens = JSON.parse(await readFile(tokenPath(), "utf8"));
  } catch {
    throw Error("Gmail not connected; run npm run gmail:connect");
  }
  if (tokens.expires_at > Date.now() + 60000) return tokens.access_token;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GMAIL_CLIENT_ID ?? "",
      client_secret: process.env.GMAIL_CLIENT_SECRET ?? "",
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error("Gmail authorization expired; reconnect");
  const next = await response.json();
  tokens = {
    ...tokens,
    access_token: next.access_token,
    expires_at: Date.now() + next.expires_in * 1000,
  };
  await saveGmailTokens(tokens);
  return tokens.access_token;
}
export async function syncGmail(db: SupabaseClient, owner: string) {
  const token = await accessToken();
  const state = await loadState(db, owner);
  const prior =
    checked(
      await db
        .from("email_messages")
        .select("provider_id,application_id,data")
        .eq("owner_id", owner),
    ) ?? [];
  const seen = new Set(prior.map((r) => r.provider_id));
  const threads: Record<string, string> = {};
  for (const row of prior)
    if (row.application_id && row.data?.threadId)
      threads[row.data.threadId] = row.application_id;
  const get = async (url: string) => {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw Error(`Gmail read failed (${res.status}); retry later`);
    return res.json();
  };
  let pageToken: string | undefined;
  let imported = 0;
  do {
    const query = new URLSearchParams({
      q: "newer_than:30d {subject:application subject:interview subject:offer subject:applying}",
      maxResults: "100",
    });
    if (pageToken) query.set("pageToken", pageToken);
    const page = await get(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages?" + query,
    );
    for (const message of page.messages ?? []) {
      if (seen.has(message.id)) continue;
      const mail = normalizeMail(
        await get(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(message.id)}?format=full`,
        ),
      );
      const match = associate(mail, state.applications, threads);
      let needsReview = true;
      const app = state.applications.find((a) => a.id === match.applicationId);
      if (
        app &&
        match.suggestedStage &&
        app.timeline.some(
          (t) =>
            t.actor === "email" &&
            t.note === `Email ${mail.id}: ${mail.subject}`,
        )
      )
        needsReview = false;
      else if (app && match.suggestedStage) {
        try {
          const evidence =
            match.suggestedStage === "submitted"
              ? [
                  ...app.evidence,
                  {
                    kind: "email" as const,
                    reference: mail.id,
                    at: mail.receivedAt,
                  },
                ]
              : app.evidence;
          const updated = transition(
            { ...app, evidence },
            match.suggestedStage,
            `Email ${mail.id}: ${mail.subject}`,
            "email",
          );
          await saveApplication(db, owner, updated);
          state.applications = state.applications.map((a) =>
            a.id === updated.id ? updated : a,
          );
          needsReview = false;
        } catch {
          /* preserve conflicting or invalid status for user review */
        }
      }
      checked(
        await db
          .from("email_messages")
          .upsert(
            {
              owner_id: owner,
              provider_id: mail.id,
              application_id: match.applicationId,
              needs_review: needsReview,
              data: { ...mail, association: match },
            },
            { onConflict: "owner_id,provider_id", ignoreDuplicates: true },
          ),
      );
      seen.add(mail.id);
      if (match.applicationId) threads[mail.threadId] = match.applicationId;
      imported++;
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return imported;
}
