import {
  PortalRecipe,
  sourceKey,
} from "../../../../../packages/connectors/src/recipes";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { sameOrigin, identity, state } from "../server";
import { updateLocal } from "../../../../../packages/database/src/local";
import {
  configuration,
  serviceClient,
  checked,
  saveApplication,
  enqueue,
  profileFingerprint,
} from "../../../../../packages/database/src/index";
import {
  Settings,
  Profile,
  Source,
  Stage,
  transition,
  profileIssues,
} from "../../../../../packages/domain/src/index";
import { runDemo } from "../../../../worker/src/demo";
const Action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("demo") }),
  z.object({ type: z.literal("pause"), paused: z.boolean() }),
  z.object({ type: z.literal("settings"), settings: Settings }),
  z.object({ type: z.literal("profile"), profile: Profile }),
  z.object({ type: z.literal("source"), source: Source }),
  z.object({ type: z.literal("review"), id: z.string() }),
  z.object({ type: z.literal("activate"), acknowledged: z.literal(true) }),
  z.object({
    type: z.literal("approve_recipe"),
    applicationId: z.uuid(),
    submitSelector: z.string().min(1).max(300),
    confirmationSelector: z.string().min(1).max(300),
    confirmationText: z.string().min(10).max(500),
  }),
  z.object({ type: z.literal("revoke_recipe"), id: z.uuid() }),
  z.object({ type: z.literal("deactivate") }),
  z.object({
    type: z.literal("status"),
    id: z.string(),
    stage: Stage,
    note: z.string().min(1).max(1000),
  }),
  z.object({ type: z.literal("retry"), id: z.string() }),
  z.object({
    type: z.literal("login"),
    email: z.email(),
    password: z.string().min(1),
  }),
  z.object({ type: z.literal("logout") }),
  z.object({
    type: z.literal("email_link"),
    id: z.uuid(),
    applicationId: z.uuid(),
    stage: Stage.optional(),
  }),
]);
export async function POST(req: NextRequest) {
  try {
    sameOrigin(req);
    const raw = await req.text();
    if (raw.length > 250000) throw Error("Request too large");
    const action = Action.parse(JSON.parse(raw));
    const config = configuration();
    if (action.type === "login") {
      if (!config.SUPABASE_URL || !config.SUPABASE_ANON_KEY)
        throw Error("Configure Supabase first");
      const client = createClient(
        config.SUPABASE_URL,
        config.SUPABASE_ANON_KEY,
        { auth: { persistSession: false } },
      );
      const { data, error } = await client.auth.signInWithPassword({
        email: action.email,
        password: action.password,
      });
      if (error || data.user?.id !== config.OWNER_ID)
        throw Error("Owner sign-in failed");
      (await cookies()).set("first-in-session", data.session!.access_token, {
        httpOnly: true,
        sameSite: "strict",
        secure: false,
        path: "/",
        maxAge: data.session!.expires_in,
      });
      return NextResponse.json({ ok: true });
    }
    if (action.type === "logout") {
      (await cookies()).delete("first-in-session");
      return NextResponse.json({ ok: true });
    }
    const { owner } = await identity();
    const current = await state();
    const db = owner ? serviceClient() : null;
    if (action.type === "demo") {
      if (owner) throw Error("Demo is only available in fixture mode");
      await runDemo();
    }
    if (action.type === "pause") {
      if (db)
        checked(
          await db
            .from("settings")
            .update({ paused: action.paused })
            .eq("owner_id", owner!),
        );
      else
        await updateLocal((s) => ({
          ...s,
          settings: { ...s.settings, paused: action.paused },
        }));
    }
    if (action.type === "settings") {
      const settings = {
        ...action.settings,
        liveEnabled: current.settings.liveEnabled,
        paused: current.settings.paused,
      };
      if (db)
        checked(
          await db.from("settings").upsert({
            owner_id: owner,
            data: settings,
            paused: settings.paused,
            live_enabled: false,
            dry_run_reviewed: false,
          }),
        );
      else
        await updateLocal((s) => ({
          ...s,
          settings: { ...settings, liveEnabled: false },
          dryRunReviewed: false,
        }));
    }
    if (action.type === "profile") {
      if (db)
        checked(
          await db.rpc("save_profile", {
            p_owner: owner,
            p_data: action.profile,
          }),
        );
      else
        await updateLocal((s) => ({
          ...s,
          profile: action.profile,
          dryRunReviewed: false,
        }));
    }
    if (action.type === "source") {
      if (db) {
        const existing = checked(
          await db
            .from("sources")
            .select("owner_id")
            .eq("id", action.source.id)
            .maybeSingle(),
        );
        if (existing && existing.owner_id !== owner)
          throw Error("Source ownership mismatch");
        checked(
          await db.from("sources").upsert({
            id: action.source.id,
            owner_id: owner,
            data: action.source,
          }),
        );
      } else {
        await updateLocal((s) => ({
          ...s,
          sources: [
            ...s.sources.filter((x) => x.id !== action.source.id),
            action.source,
          ],
        }));
      }
    }
    if (action.type === "status") {
      const app = current.applications.find((a) => a.id === action.id);
      if (!app) throw Error("Application not found");
      const next = transition(app, action.stage, action.note, "user");
      if (db) await saveApplication(db, owner!, next);
      else
        await updateLocal((s) => ({
          ...s,
          applications: s.applications.map((a) =>
            a.id === next.id ? next : a,
          ),
        }));
    }
    if (action.type === "retry") {
      if (!db)
        throw Error("Fixture applications cannot be sent to a real worker");
      const app = current.applications.find((a) => a.id === action.id);
      if (!app || app.stage !== "needs_input")
        throw Error("Only applications needing input can be reconsidered");
      await saveApplication(
        db,
        owner!,
        transition(app, "discovered", "User requested reevaluation", "user"),
      );
      await enqueue(db, owner!, "evaluate", app.id);
    }
    if (action.type === "review") {
      const app = current.applications.find((a) => a.id === action.id);
      if (
        !db ||
        !app ||
        app.fixture ||
        app.stage !== "ready" ||
        !app.resumePath ||
        !app.preparation ||
        app.preparation.missing.length
      )
        throw Error("A complete real prepared form is required before review");
      if (
        app.preparation.profileFingerprint !==
        profileFingerprint(current.profile)
      )
        throw Error("Profile changed; prepare the form again before reviewing");
      await saveApplication(db, owner!, {
        ...app,
        preparation: {
          ...app.preparation,
          reviewedAt: new Date().toISOString(),
        },
      });
      checked(
        await db
          .from("settings")
          .update({ dry_run_reviewed: true })
          .eq("owner_id", owner!),
      );
    }
    if (action.type === "email_link") {
      if (!db)
        throw Error("Gmail messages require a connected Supabase workspace");
      const mail = checked(
        await db
          .from("email_messages")
          .select("*")
          .eq("id", action.id)
          .eq("owner_id", owner!)
          .single(),
      );
      const app = current.applications.find(
        (a) => a.id === action.applicationId,
      );
      if (!app || app.fixture) throw Error("Choose a real application");
      if (action.stage) {
        const evidence =
          action.stage === "submitted"
            ? [
                ...app.evidence,
                {
                  kind: "email" as const,
                  reference: mail.provider_id,
                  at: mail.data.receivedAt,
                },
              ]
            : app.evidence;
        await saveApplication(
          db,
          owner!,
          transition(
            { ...app, evidence },
            action.stage,
            `Reviewed email: ${String(mail.data.subject).slice(0, 300)}`,
            "user",
          ),
        );
      }
      checked(
        await db
          .from("email_messages")
          .update({ application_id: app.id, needs_review: false })
          .eq("id", mail.id)
          .eq("owner_id", owner!),
      );
    }
    if (action.type === "approve_recipe") {
      if (!db) throw Error("Fixture mode cannot approve production recipes");
      const app = current.applications.find(
        (a) => a.id === action.applicationId,
      );
      if (
        !app ||
        app.fixture ||
        !app.preparation?.reviewedAt ||
        app.preparation.missing.length
      )
        throw Error("Review a complete real dry run first");
      if (
        app.preparation.profileFingerprint !==
        profileFingerprint(current.profile)
      )
        throw Error("Profile changed; repeat dry run");
      const recipe = PortalRecipe.parse({
        id: crypto.randomUUID(),
        owner_id: owner,
        source_key: sourceKey(app.job.url),
        fingerprint: app.preparation.fingerprint,
        submit_selector: action.submitSelector,
        confirmation_selector: action.confirmationSelector,
        confirmation_text: action.confirmationText,
        reviewed_application_id: app.id,
        verified_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
        revoked: false,
      });
      checked(
        await db
          .from("portal_recipes")
          .upsert(recipe, { onConflict: "owner_id,source_key,fingerprint" }),
      );
    }
    if (action.type === "revoke_recipe") {
      if (!db) throw Error("Supabase is required");
      checked(
        await db
          .from("portal_recipes")
          .update({ revoked: true })
          .eq("owner_id", owner!)
          .eq("id", action.id),
      );
    }
    if (action.type === "deactivate") {
      if (db)
        checked(
          await db
            .from("settings")
            .update({ live_enabled: false })
            .eq("owner_id", owner!),
        );
    }
    if (action.type === "activate") {
      if (!db) throw Error("Fixture mode cannot enable live applications");
      const missing = profileIssues(current.profile);
      if (missing.length)
        throw Error(`Complete profile: ${missing.join(", ")}`);
      if (!current.dryRunReviewed) throw Error("Review a real dry run first");
      checked(await db.rpc("activate_live", { p_owner: owner }));
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
