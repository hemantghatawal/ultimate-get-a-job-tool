import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  configuration,
  userClient,
  loadState,
} from "../../../../packages/database/src/index";
import { rootDir, readLocal } from "../../../../packages/database/src/local";
try {
  process.loadEnvFile(path.join(rootDir(), ".env"));
} catch {}
export function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!host || !["127.0.0.1:3000", "localhost:3000"].includes(host))
    throw Error("Local dashboard access only");
  if (origin && origin !== `http://${host}`)
    throw Error("Cross-origin request blocked");
}
export async function identity() {
  const config = configuration();
  if (config.APP_MODE === "fixture") return { owner: null, db: null };
  const token = (await cookies()).get("first-in-session")?.value;
  if (!token) throw Error("Sign in to your Supabase account in Setup");
  const db = userClient(token);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user || data.user.id !== config.OWNER_ID)
    throw Error("Owner authentication required");
  return { owner: data.user.id, db };
}
export async function state() {
  const { owner, db } = await identity();
  return owner && db ? loadState(db, owner) : readLocal();
}
export async function progress() {
  return JSON.parse(
    await readFile(path.join(rootDir(), "docs/progress.json"), "utf8"),
  );
}
