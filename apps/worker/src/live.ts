import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { transition } from "../../../packages/domain/src/index";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  loadState,
  saveApplication,
  reserveSubmission,
  checked,
  profileFingerprint,
} from "../../../packages/database/src/index";
import { rootDir } from "../../../packages/database/src/local";
import {
  PortalRecipe,
  matchingRecipe,
  sourceKey,
} from "../../../packages/connectors/src/recipes";
import { BrowserSubmissionAdapter } from "../../../packages/connectors/src/live";
import { submitApplication, type SubmissionRepository } from "./submission";
export async function processLiveApplications(
  db: SupabaseClient,
  owner: string,
) {
  const state = await loadState(db, owner);
  const recipes = (
    checked(
      await db.from("portal_recipes").select("*").eq("owner_id", owner),
    ) ?? []
  ).map((r) => PortalRecipe.parse(r));
  const candidates = state.applications.filter(
    (a) =>
      ["submitting", "submission_uncertain"].includes(a.stage) ||
      (!state.settings.paused &&
        state.settings.liveEnabled &&
        a.stage === "ready"),
  );
  for (const app of candidates) {
    const recovering = ["submitting", "submission_uncertain"].includes(
      app.stage,
    );
    const recipe = recovering
      ? recipes.find(
          (r) =>
            r.source_key === sourceKey(app.job.url) &&
            r.fingerprint === app.preparation?.fingerprint,
        )
      : matchingRecipe(app, recipes);
    if (!recipe) continue;
    if (
      !app.preparation ||
      (!recovering &&
        app.preparation.profileFingerprint !==
          profileFingerprint(state.profile))
    )
      continue;
    const dir = path.join(rootDir(), ".runtime/artifacts", app.id);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    let resume = path.join(dir, "submitted-resume.pdf");
    if (!recovering) {
      if (!app.resumePath) continue;
      const { data, error } = await db.storage
        .from("resumes")
        .download(app.resumePath);
      if (error) throw error;
      await writeFile(resume, Buffer.from(await data.arrayBuffer()), {
        mode: 0o600,
      });
    }
    const adapter = new BrowserSubmissionAdapter(recipe, resume, dir);
    const repository: SubmissionRepository = {
      load: async (id) => {
        const fresh = await loadState(db, owner);
        const application = fresh.applications.find((a) => a.id === id);
        if (!application) throw Error("Application missing");
        return { state: fresh, application };
      },
      reserve: async (id) => Boolean(await reserveSubmission(db, owner, id)),
      save: async (a) => saveApplication(db, owner, a),
    };
    try {
      const result = await submitApplication(app.id, repository, adapter);
      if (
        result.status === "blocked" &&
        result.reasons.includes("Form preparation failed or requires input")
      ) {
        const fresh = await repository.load(app.id);
        if (fresh.application.stage === "ready")
          await repository.save(
            transition(
              {
                ...fresh.application,
                nextAction:
                  "Review the changed form or missing answers, then retry preparation.",
              },
              "needs_input",
              result.reasons.join("; "),
            ),
          );
      }
    } finally {
      await adapter.close();
    }
    // Evidence upload can be retried independently; local receipt still supports crash recovery.
    try {
      const bytes = await readFile(path.join(dir, "confirmation.png"));
      checked(
        await db.storage
          .from("application-evidence")
          .upload(`${owner}/${app.id}/confirmation.png`, bytes, {
            contentType: "image/png",
            upsert: true,
          }),
      );
    } catch {
      /* receipt remains local; do not resubmit on upload failure */
    }
  }
}
