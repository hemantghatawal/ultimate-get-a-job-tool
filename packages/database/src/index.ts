import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  Snapshot,
  initialState,
  type Snapshot as State,
  Application,
  Source,
  Profile,
  Settings,
} from "../../domain/src/index";
export const Config = z.object({
  APP_MODE: z.enum(["fixture", "dry-run", "live"]).default("fixture"),
  SUPABASE_URL: z.url().optional(),
  SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  OWNER_ID: z.uuid().optional(),
});
export function configuration() {
  const raw = Object.fromEntries(
    Object.entries(process.env).filter(([, v]) => v !== ""),
  );
  const config = Config.parse(raw);
  if (
    config.APP_MODE !== "fixture" &&
    (!config.SUPABASE_URL ||
      !config.SUPABASE_SERVICE_ROLE_KEY ||
      !config.OWNER_ID)
  )
    throw Error(
      "Supabase URL, service key, and owner ID are required outside fixture mode",
    );
  return config;
}
export function serviceClient() {
  const c = configuration();
  if (!c.SUPABASE_URL || !c.SUPABASE_SERVICE_ROLE_KEY)
    throw Error("Supabase is not configured");
  return createClient(c.SUPABASE_URL, c.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export function userClient(token: string) {
  const c = configuration();
  if (!c.SUPABASE_URL || !c.SUPABASE_ANON_KEY)
    throw Error("Supabase public configuration missing");
  return createClient(c.SUPABASE_URL, c.SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
}
function checked<T>({ data, error }: { data: T; error: unknown }): T {
  if (error) throw error;
  return data;
}
export async function loadState(
  db: SupabaseClient,
  owner: string,
): Promise<State> {
  const [settings, profile, sources, applications, worker] = await Promise.all([
    db.from("settings").select("*").eq("owner_id", owner).maybeSingle(),
    db.from("profiles").select("data").eq("owner_id", owner).maybeSingle(),
    db.from("sources").select("data").eq("owner_id", owner),
    db
      .from("applications")
      .select("data")
      .eq("owner_id", owner)
      .order("created_at", { ascending: false }),
    db.from("worker_health").select("*").eq("owner_id", owner).maybeSingle(),
  ]);
  const s = checked(settings);
  const p = checked(profile);
  const w = checked(worker);
  return Snapshot.parse({
    ...initialState(),
    mode: s?.live_enabled ? "live" : "dry-run",
    settings: Settings.parse({
      ...s?.data,
      paused: s?.paused ?? false,
      liveEnabled: s?.live_enabled ?? false,
    }),
    profile: p ? Profile.parse(p.data) : initialState().profile,
    sources: checked(sources)?.map((r) => Source.parse(r.data)) ?? [],
    applications:
      checked(applications)?.map((r) => Application.parse(r.data)) ?? [],
    dryRunReviewed: s?.dry_run_reviewed ?? false,
    worker: {
      lastHeartbeat: w?.last_heartbeat ?? null,
      status: w?.status ?? "Not started",
    },
  });
}
export async function saveApplication(
  db: SupabaseClient,
  owner: string,
  app: Application,
) {
  checked(await db.rpc("save_application", { p_owner: owner, p_data: app }));
}
export async function enqueue(
  db: SupabaseClient,
  owner: string,
  kind: string,
  id: string,
) {
  return checked(
    await db.rpc("enqueue_work", { p_owner: owner, p_kind: kind, p_id: id }),
  );
}
export async function heartbeat(
  db: SupabaseClient,
  owner: string,
  status: string,
) {
  checked(
    await db
      .from("worker_health")
      .upsert({
        owner_id: owner,
        last_heartbeat: new Date().toISOString(),
        status,
      }),
  );
}
export async function reserveSubmission(
  db: SupabaseClient,
  owner: string,
  application: string,
) {
  return checked(
    await db.rpc("reserve_submission", {
      p_owner: owner,
      p_application: application,
    }),
  );
}
export { checked };

export function profileFingerprint(profile: unknown) {
  return createHash("sha256").update(JSON.stringify(profile)).digest("hex");
}
