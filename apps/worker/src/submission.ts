import {
  submissionBlockers,
  transition,
  type Application,
  type Snapshot,
} from "../../../packages/domain/src/index";
export type Confirmation = {
  reference: string;
  at: string;
  kind: "confirmation" | "email";
};
export interface SubmissionRepository {
  load(id: string): Promise<{ state: Snapshot; application: Application }>;
  /** Atomically checks latest settings and reserves capacity. False means already reserved. */
  reserve(id: string): Promise<boolean>;
  save(application: Application): Promise<void>;
}
export interface VerifiedSubmissionAdapter {
  /** Must be backed by recorded employer-specific dry-run evidence, never a platform-wide flag. */
  verifiedFor(application: Application): Promise<boolean>;
  /** Must not submit. Must reject missing fields, changed forms, and challenges. */
  prepare(
    application: Application,
    state: Snapshot,
  ): Promise<{ fingerprint: string; answers: Record<string, string> }>;
  /** One attempt only. A timeout is ambiguous, never permission to repeat. */
  submit(
    application: Application,
    prepared: { fingerprint: string; answers: Record<string, string> },
  ): Promise<Confirmation | null>;
  reconcile(application: Application): Promise<Confirmation | null>;
}
export type SubmissionResult = {
  status: "blocked" | "already_reserved" | "submitted" | "submission_uncertain";
  reasons: string[];
};
export async function submitApplication(
  id: string,
  repository: SubmissionRepository,
  adapter: VerifiedSubmissionAdapter,
): Promise<SubmissionResult> {
  const initial = await repository.load(id);
  if (
    ["submitting", "submission_uncertain"].includes(initial.application.stage)
  )
    return reconcileApplication(id, repository, adapter);
  let reasons = submissionBlockers(
    initial.state,
    initial.application,
    await adapter.verifiedFor(initial.application),
  );
  if (reasons.length) return { status: "blocked", reasons };
  let prepared;
  try {
    prepared = await adapter.prepare(initial.application, initial.state);
  } catch {
    return {
      status: "blocked",
      reasons: ["Form preparation failed or requires input"],
    };
  }
  const latest = await repository.load(id);
  reasons = submissionBlockers(
    latest.state,
    latest.application,
    await adapter.verifiedFor(latest.application),
  );
  if (
    JSON.stringify(initial.state.profile) !==
    JSON.stringify(latest.state.profile)
  )
    reasons.push("Profile changed during preparation");
  if (initial.application.resumePath !== latest.application.resumePath)
    reasons.push("Resume changed during preparation");
  if (reasons.length) return { status: "blocked", reasons };
  // Reserve is the final database gate. Once reserved, any unconfirmed exception is uncertain.
  try {
    if (!(await repository.reserve(id)))
      return {
        status: "already_reserved",
        reasons: ["Reservation already exists; reconcile before another attempt"],
      };
  } catch {
    // A late pause, cap, revoked recipe, or database failure must not stop discovery.
    // No portal interaction has occurred. If the reservation committed, the next
    // load sees submitting and reconciles instead of attempting another submission.
    return {status: "blocked", reasons: ["Reservation unavailable; recheck controls and capacity"]};
  }
  let app = transition(
    { ...latest.application, answers: prepared.answers },
    "submitting",
    "Daily capacity reserved; attempting submission once",
  );
  try {
    await repository.save(app);
    const confirmation = await adapter.submit(app, prepared);
    if (confirmation) {
      const completed = confirmed(app, confirmation);
      await repository.save(completed);
      return { status: "submitted", reasons: [] };
    }
    app = transition(
      {
        ...app,
        nextAction: "No confirmation received. Reconcile before any retry.",
      },
      "submission_uncertain",
      "Submission outcome could not be confirmed",
    );
    await repository.save(app);
    return { status: "submission_uncertain", reasons: [app.nextAction] };
  } catch {
    // Includes a lost database write after a successful remote submit: reconciliation is mandatory.
    const uncertain = transition(
      {
        ...app,
        nextAction:
          "An error occurred around submission. Check confirmation before retrying.",
      },
      "submission_uncertain",
      "Submission interrupted; reservation retained",
    );
    await repository.save(uncertain).catch(() => {});
    return { status: "submission_uncertain", reasons: [uncertain.nextAction] };
  }
}
function confirmed(app: Application, confirmation: Confirmation) {
  if (
    !confirmation.reference.trim() ||
    !Number.isFinite(Date.parse(confirmation.at))
  )
    throw Error("Invalid confirmation evidence");
  return transition(
    {
      ...app,
      evidence: [...app.evidence, confirmation],
      nextAction: "Await employer response",
    },
    "submitted",
    "Submission confirmed by recorded evidence",
  );
}
export async function reconcileApplication(
  id: string,
  repository: SubmissionRepository,
  adapter: VerifiedSubmissionAdapter,
): Promise<SubmissionResult> {
  const { application } = await repository.load(id);
  let app = application;
  if (!["submitting", "submission_uncertain"].includes(app.stage))
    return {
      status: "blocked",
      reasons: ["Only uncertain or interrupted submissions can be reconciled"],
    };
  if (app.stage === "submitting") {
    app = transition(
      app,
      "submission_uncertain",
      "Recovering an interrupted submission",
    );
    await repository.save(app);
  }
  const confirmation = await adapter.reconcile(app);
  if (!confirmation)
    return {
      status: "submission_uncertain",
      reasons: ["No conclusive evidence yet; do not resubmit"],
    };
  await repository.save(confirmed(app, confirmation));
  return { status: "submitted", reasons: [] };
}
