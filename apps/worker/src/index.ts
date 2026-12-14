import {processLiveApplications} from "./live";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import {
  configuration,
  serviceClient,
  loadState,
  saveApplication,
  enqueue,
  heartbeat,
  checked,
  profileFingerprint,
} from "../../../packages/database/src/index";
import { rootDir, updateLocal } from "../../../packages/database/src/local";
import {
  eligibility,
  profileIssues,
  newApplication,
  transition,
  Match,
  type Application,
} from "../../../packages/domain/src/index";
import {
  discover,
  duplicateKind,
} from "../../../packages/connectors/src/index";
import { enrichPublication } from "../../../packages/connectors/src/publication";
import { prepareLever } from "../../../packages/connectors/src/lever";
import { renderResume } from "../../../packages/resumes/src/index";
import { syncGmail } from "./gmail";
import { interpret, cacheKey } from "./codex";
const config = configuration();
let stop = false;
process.on("SIGINT", () => {
  stop = true;
});
process.on("SIGTERM", () => {
  stop = true;
});
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
if (config.APP_MODE === "fixture") {
  console.log("Fixture worker running. No real portals or AI calls.");
  while (!stop) {
    await updateLocal((s) => ({
      ...s,
      worker: {
        lastHeartbeat: new Date().toISOString(),
        status: s.settings.paused ? "Paused" : "Fixture worker healthy",
      },
    }));
    await delay(5000);
  }
} else {
  const db = serviceClient(),
    owner = config.OWNER_ID!,
    lease = crypto.randomUUID();
  let lastPoll = 0;
  let lastMail = 0;
  if (
    !checked(await db.rpc("acquire_worker", { p_owner: owner, p_lease: lease }))
  )
    throw Error("Another worker holds the lease");
  const keepalive = setInterval(() => {
    void db
      .rpc("acquire_worker", { p_owner: owner, p_lease: lease })
      .then(({ data, error }) => {
        if (error || !data) {
          stop = true;
          console.error("Worker lease lost; stopping");
        }
      });
  }, 30000);
  console.log(
    "Supabase worker running; portal submissions remain blocked until verified.",
  );
  try {
    while (!stop) {
      try {
        const state = await loadState(db, owner);
        await heartbeat(
          db,
          owner,
          state.settings.paused ? "Paused" : "Monitoring",
        );
        if (state.settings.paused) {
          await delay(2000);
          continue;
        }
        if (Date.now() - lastPoll > 300000) {
          const all = state.applications.map((a) => a.job);
          for (const source of state.sources.filter((s) => s.enabled)) {
            if (stop) break;
            try {
              const jobs = await discover(source);
              for (const discovered of jobs) {
                let job = discovered;
                const duplicate = duplicateKind(job, all);
                if (duplicate === "exact") continue;
                if (duplicate === "ambiguous") job.repost = true;
                if (!job.baseline && !job.repost)
                  job = await enrichPublication(job);
                const app = newApplication(job);
                await saveApplication(db, owner, app);
                await enqueue(db, owner, "evaluate", app.id);
                all.push(job);
              }
              checked(
                await db
                  .from("sources")
                  .update({
                    data: {
                      ...source,
                      baselineAt: source.baselineAt ?? new Date().toISOString(),
                      lastCheckedAt: new Date().toISOString(),
                      error: null,
                    },
                  })
                  .eq("id", source.id)
                  .eq("owner_id", owner),
              );
            } catch {
              checked(
                await db
                  .from("sources")
                  .update({
                    data: {
                      ...source,
                      lastCheckedAt: new Date().toISOString(),
                      error: "Source check failed. Retrying in five minutes.",
                    },
                  })
                  .eq("id", source.id)
                  .eq("owner_id", owner),
              );
            }
          }
          lastPoll = Date.now();
        }
        if (
          process.env.GMAIL_SYNC_ENABLED === "true" &&
          Date.now() - lastMail > 300000
        ) {
          lastMail = Date.now();
          try {
            await syncGmail(db, owner);
          } catch {
            await heartbeat(
              db,
              owner,
              "Gmail sync needs attention; application processing continues",
            );
          }
        }
        await processLiveApplications(db, owner);
        const messages = checked(await db.rpc("read_work")) as {
          msg_id: number;
          message: { owner: string; kind: string; id: string };
        }[];
        for (const message of messages ?? []) {
          if (message.message.owner !== owner)
            throw Error("Queue ownership mismatch");
          const latest = await loadState(db, owner);
          let app = latest.applications.find(
            (a) => a.id === message.message.id,
          );
          if (!app) {
            checked(await db.rpc("ack_work", { p_message: message.msg_id }));
            continue;
          }
          if (app.stage === "submitting") {
            app = transition(
              app,
              "submission_uncertain",
              "Worker restarted during submission; reconcile before retry",
            );
            await saveApplication(db, owner, app);
          }
          if (!["discovered", "eligible", "preparing"].includes(app.stage)) {
            checked(await db.rpc("ack_work", { p_message: message.msg_id }));
            continue;
          }
          const eligible = eligibility(
            app.job,
            latest.profile,
            latest.settings,
          );
          const missing = profileIssues(latest.profile);
          if (!eligible.ok || missing.length) {
            const stage =
              eligible.needsInput || missing.length ? "needs_input" : "skipped";
            app = {
              ...app,
              nextAction: missing.length
                ? `Complete profile: ${missing.join(", ")}`
                : eligible.reason,
            };
            app = transition(app, stage, app.nextAction);
            await saveApplication(db, owner, app);
            checked(await db.rpc("ack_work", { p_message: message.msg_id }));
            continue;
          }
          if (app.stage === "discovered")
            app = transition(app, "eligible", eligible.reason);
          if (app.stage === "eligible")
            app = transition(
              app,
              "preparing",
              "Preparing subscription-backed match",
            );
          await saveApplication(db, owner, app);
          const cacheDir = path.join(rootDir(), ".runtime/cache");
          await mkdir(cacheDir, { recursive: true, mode: 0o700 });
          const cacheFile = path.join(
            cacheDir,
            cacheKey(app.job, latest.profile) + ".json",
          );
          let match;
          try {
            match = Match.parse(JSON.parse(await readFile(cacheFile, "utf8")));
          } catch {
            match = await interpret(app.job, latest.profile);
            await writeFile(cacheFile, JSON.stringify(match), { mode: 0o600 });
          }
          app = { ...app, score: match.score, reasons: match.reasons };
          if (match.score < latest.settings.threshold) {
            app = transition(
              app,
              "skipped",
              "Below configured match threshold",
            );
            await saveApplication(db, owner, app);
            checked(await db.rpc("ack_work", { p_message: message.msg_id }));
            continue;
          }
          const fresh = await loadState(db, owner);
          if (
            fresh.settings.paused ||
            match.score < fresh.settings.threshold ||
            profileFingerprint(fresh.profile) !==
              profileFingerprint(latest.profile) ||
            !eligibility(app.job, fresh.profile, fresh.settings).ok
          ) {
            app = transition(
              app,
              "needs_input",
              "Rules or freshness changed during preparation",
            );
            await saveApplication(db, owner, app);
            checked(await db.rpc("ack_work", { p_message: message.msg_id }));
            continue;
          }
          const dir = path.join(rootDir(), ".runtime/artifacts", app.id);
          const resume = await renderResume(latest.profile, match, dir);
          const storagePath = `${owner}/${app.id}/${resume.hash}.pdf`;
          checked(
            await db.storage
              .from("resumes")
              .upload(storagePath, await readFile(resume.file), {
                contentType: "application/pdf",
                upsert: false,
              })
              .then((r) =>
                r.error?.message.includes("already exists")
                  ? { data: r.data, error: null }
                  : r,
              ),
          );
          checked(
            await db
              .from("resume_versions")
              .upsert(
                {
                  owner_id: owner,
                  application_id: app.id,
                  content_hash: resume.hash,
                  storage_path: storagePath,
                },
                {
                  onConflict: "owner_id,application_id,content_hash",
                  ignoreDuplicates: true,
                },
              ),
          );
          app = {
            ...app,
            resumePath: storagePath,
            nextAction:
              "Resume prepared. Portal dry-run verification required.",
          };
          app = transition(app, "ready", "Verified fact resume rendered");
          await saveApplication(db, owner, app);
          if (app.job.source === "Lever") {
            try {
              const prepared = await prepareLever(
                app.job,
                latest.profile,
                resume.file,
                dir,
              );
              const screenshotPath = `${owner}/${app.id}/${Date.now()}-prepared.png`;
              checked(
                await db.storage
                  .from("application-evidence")
                  .upload(screenshotPath, await readFile(prepared.screenshot), {
                    contentType: "image/png",
                    upsert: false,
                  }),
              );
              app = {
                ...app,
                preparation: {
                  screenshotPath,
                  fingerprint: prepared.fingerprint,
                  profileFingerprint: profileFingerprint(latest.profile),
                  preparedAt: new Date().toISOString(),
                  missing: prepared.missing,
                  reviewedAt: null,
                },
                answers: prepared.answers,
                nextAction: prepared.missing.length
                  ? `Needs input: ${prepared.missing.join(", ")}`
                  : "Dry run prepared; submission adapter still requires verification",
              };
              if (prepared.missing.length)
                app = transition(app, "needs_input", app.nextAction);
            } catch {
              app = transition(
                {
                  ...app,
                  nextAction:
                    "Portal preparation failed; inspect form manually",
                },
                "needs_input",
                "Dry-run form could not be prepared",
              );
            }
            await saveApplication(db, owner, app);
          }
          checked(await db.rpc("ack_work", { p_message: message.msg_id }));
        }
      } catch (e) {
        await heartbeat(db, owner, (e as Error).message.slice(0, 180)).catch(
          () => {},
        );
        console.error("Worker task paused; see dashboard health.");
        await delay(30000);
      }
      await delay(2000);
    }
  } finally {
    clearInterval(keepalive);
  }
}
