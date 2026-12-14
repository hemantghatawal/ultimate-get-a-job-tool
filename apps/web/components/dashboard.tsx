"use client";
import { useEffect, useState, useCallback } from "react";
import type {
  Snapshot,
  Application,
  Profile,
  Settings,
  Source,
} from "../../../packages/domain/src/index";
import { profileIssues } from "../../../packages/domain/src/index";
type Task = {
  id: string;
  title: string;
  status: string;
  evidence: string[];
  blocker?: string;
};
type Progress = {
  updatedAt: string;
  currentMilestone: string;
  nextOutcome: string;
  blockers: { title: string; detail: string }[];
  milestones: {
    id: string;
    title: string;
    description: string;
    tasks: Task[];
  }[];
};
type Capability = {
  name: string;
  discovery: string;
  preparation: string;
  submission: string;
  status: string;
  reason: string;
};
type EmailRecord = {
  id: string;
  provider_id: string;
  application_id: string | null;
  needs_review: boolean;
  data: {
    subject: string;
    from: string;
    text: string;
    receivedAt: string;
    association?: { reason: string; suggestedStage: string | null };
  };
};
type Data = {
  recipes?: {
    id: string;
    source_key: string;
    expires_at: string;
    revoked: boolean;
  }[];
  emails?: EmailRecord[];
  state?: Snapshot;
  progress: Progress;
  capabilities: Capability[];
  error?: string;
};
const label = (v: string) =>
  v.replaceAll("_", " ").replace(/^./, (x) => x.toUpperCase());
const date = (v: string | null) =>
  v
    ? new Date(v).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
function Badge({ value }: { value: string }) {
  return <span className={`badge ${value}`}>{label(value)}</span>;
}
export default function Dashboard() {
  const [data, setData] = useState<Data | null>(null),
    [tab, setTab] = useState("Overview"),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(""),
    [view, setView] = useState("table"),
    [selected, setSelected] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/state");
      setData(await response.json());
    } catch {
      setMessage(
        "Could not reach the local server. Retry after starting npm run dev.",
      );
    }
  }, []);
  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("view");
    const names: Record<string, string> = {
      progress: "Project progress",
      applications: "Applications",
      sources: "Sources",
      responses: "Responses",
      setup: "Setup",
      overview: "Overview",
    };
    if (initial && names[initial]) setTab(names[initial]);
    void refresh();
    const interval = setInterval(() => void refresh(), 10000);
    return () => clearInterval(interval);
  }, [refresh]);
  async function action(body: unknown) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      await refresh();
      setMessage("Saved successfully.");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const key = tab === "Project progress" ? "progress" : tab.toLowerCase();
    window.history.replaceState(null, "", `?view=${key}`);
  }, [tab]);
  const state = data?.state;
  const apps = state?.applications ?? [];
  const visible = apps.filter((a) =>
    `${a.job.company} ${a.job.title} ${a.stage}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const app = apps.find((a) => a.id === selected);
  const tasks = data?.progress.milestones.flatMap((m) => m.tasks) ?? [];
  const verified = tasks.filter((t) => t.status === "verified").length;
  return (
    <div className="workspace">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="First In home">
          <span className="brandmark">fi</span>first in
          <span className="brand-period">.</span>
        </a>
        <p className="workspace-label">PERSONAL WORKSPACE</p>
        <nav aria-label="Main navigation">
          {[
            "Overview",
            "Applications",
            "Responses",
            "Sources",
            "Project progress",
            "Setup",
          ].map((name, i) => (
            <button
              key={name}
              aria-current={tab === name ? "page" : undefined}
              className={tab === name ? "navitem active" : "navitem"}
              onClick={() => {
                setTab(name);
                setSelected(null);
              }}
            >
              <span className="nav-symbol">
                {["◫", "▤", "✉", "⌘", "✓", "⚙"][i]}
              </span>
              {name}
              {name === "Applications" && (
                <span className="navcount">{apps.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="worker-dot" />
          <strong>Your Mac is the worker</strong>
          <p>{state?.worker.status ?? "Waiting for configuration"}</p>
          <small>
            Last heartbeat {date(state?.worker.lastHeartbeat ?? null)}
          </small>
        </div>
        <div className="identity">
          <span className="avatar">
            {state?.profile.name?.slice(0, 1) || "K"}
          </span>
          <div>
            <strong>{state?.profile.name || "Your workspace"}</strong>
            <small>ChatGPT Plus · Codex CLI</small>
          </div>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <span>
            Workspace <span className="slash">/</span> {tab}
          </span>
          <div>
            <span className="mode">
              {state?.mode === "fixture"
                ? "Fixture preview"
                : state?.mode === "live"
                  ? "Live"
                  : "Dry run"}
            </span>
            <button className="quiet" onClick={() => void refresh()}>
              Refresh
            </button>
          </div>
        </header>
        <div className="content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">YOUR NEXT CHAPTER</p>
              <h1>
                {tab === "Overview" ? "A clearer path to your next role." : tab}
              </h1>
              <p className="subheading">
                {tab === "Overview"
                  ? "Fresh opportunities. Thoughtful applications. Everything accounted for."
                  : tab === "Project progress"
                    ? "See what works, what is being built, and what needs your input."
                    : tab === "Applications"
                      ? "Every application, the exact resume, and what happens next."
                      : tab === "Sources"
                        ? "Connect company boards. Track each platform’s real capabilities."
                        : tab === "Responses"
                          ? "Recruiter replies, confirmations, and updates linked to the right application."
                          : "Your verified experience and the rules that guide every application."}
              </p>
            </div>
            {state && (
              <button
                className="button secondary"
                disabled={busy}
                onClick={() =>
                  void action({ type: "pause", paused: !state.settings.paused })
                }
              >
                {state.settings.paused ? "Resume worker" : "Pause worker"}
              </button>
            )}
          </div>
          {message && (
            <div role="status" className="notice dismissible">
              {message}
              <button
                aria-label="Dismiss message"
                onClick={() => setMessage("")}
              >
                ×
              </button>
            </div>
          )}
          {!data && <div className="empty">Loading your workspace…</div>}
          {data?.error && (
            <div className="notice">
              {data.error}{" "}
              <button onClick={() => setTab("Setup")}>Open Setup</button>
            </div>
          )}
          {state?.mode === "fixture" && (
            <div className="fixture-banner">
              <div>
                <strong>A safe place to start.</strong> This is fixture mode.
                Sample records are labeled; no real applications are sent.
              </div>
              <button
                disabled={busy}
                onClick={() => void action({ type: "demo" })}
              >
                {busy ? "Working…" : "Run fixture demo"} <span>↗</span>
              </button>
            </div>
          )}
          {tab === "Overview" && data && (
            <>
              <div className="stats">
                <Stat
                  title="Applications tracked"
                  value={apps.length}
                  note={
                    state?.mode === "fixture"
                      ? "Controlled sample records"
                      : "Your application history"
                  }
                />
                <Stat
                  title="Confirmed submissions"
                  value={apps.filter((a) => a.submittedAt && !a.fixture).length}
                  note="Evidence-backed, real applications"
                />
                <Stat
                  title="Needs your input"
                  value={apps.filter((a) => a.stage === "needs_input").length}
                  note="Questions and preparation blockers"
                />
                <Stat
                  title="Build checks verified"
                  value={`${verified} / ${tasks.length}`}
                  note="Open Project progress for evidence"
                />
              </div>
              <div className="overview-grid">
                <section className="panel">
                  <div className="section-heading">
                    <h2>Your application pipeline</h2>
                    <button
                      className="text-button"
                      onClick={() => setTab("Applications")}
                    >
                      View all ↗
                    </button>
                  </div>
                  <div className="pipeline">
                    {["discovered", "preparing", "ready", "submitted"].map(
                      (s, i) => (
                        <div key={s}>
                          <span className="step">0{i + 1}</span>
                          <strong>
                            {apps.filter((a) => a.stage === s).length}
                          </strong>
                          <span>{label(s)}</span>
                        </div>
                      ),
                    )}
                  </div>
                  {apps.length ? (
                    <div className="recent">
                      {apps.slice(0, 3).map((a) => (
                        <button
                          className="application-row"
                          key={a.id}
                          onClick={() => {
                            setTab("Applications");
                            setSelected(a.id);
                          }}
                        >
                          <span className="company-icon">
                            {a.job.company[0]}
                          </span>
                          <span>
                            <strong>{a.job.title}</strong>
                            <small>
                              {a.job.company} · {a.job.location}
                            </small>
                          </span>
                          <Badge value={a.stage} />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="empty">
                      <span className="empty-icon">▤</span>
                      <h3>Your next opportunity starts here</h3>
                      <p>
                        Run a fixture demo to explore the workflow, then connect
                        your profile and company boards.
                      </p>
                      <button
                        className="text-button"
                        onClick={() => setTab("Setup")}
                      >
                        Set up your workspace ↗
                      </button>
                    </div>
                  )}
                </section>
                <section className="panel next-panel">
                  <p className="eyebrow">BUILDING YOUR SYSTEM</p>
                  <h2>
                    {data.progress.currentMilestone} ·{" "}
                    {
                      data.progress.milestones.find(
                        (m) => m.id === data.progress.currentMilestone,
                      )?.title
                    }
                  </h2>
                  <p>{data.progress.nextOutcome}</p>
                  <button
                    className="button"
                    onClick={() => setTab("Project progress")}
                  >
                    Check project progress <span>→</span>
                  </button>
                  <div className="small-divider" />
                  <strong>
                    {data.state?.settings.liveEnabled
                      ? "Live applications enabled"
                      : "Live applications disabled"}
                  </strong>
                  <p className="small">
                    Connect your profile and verify a real dry run before
                    activation.
                  </p>
                </section>
              </div>
              <section className="panel">
                <div className="section-heading">
                  <h2>Your application rules</h2>
                  <button
                    className="text-button"
                    onClick={() => setTab("Setup")}
                  >
                    Edit rules ↗
                  </button>
                </div>
                <div className="rules-summary">
                  <div>
                    <strong>
                      {state?.settings.threshold ?? 60}
                      <small>/100</small>
                    </strong>
                    <span>Minimum fit score</span>
                  </div>
                  <div>
                    <strong>
                      {state?.settings.freshnessHours ?? 24}
                      <small>hours</small>
                    </strong>
                    <span>Maximum posting age</span>
                  </div>
                  <div>
                    <strong>
                      {state?.settings.dailyLimit ?? 25}
                      <small>per day</small>
                    </strong>
                    <span>Submission ceiling · India time</span>
                  </div>
                </div>
              </section>
            </>
          )}
          {tab === "Project progress" && data && (
            <>
              <div className="progress-intro">
                <div>
                  <span className="big-number">
                    {verified}
                    <small> / {tasks.length}</small>
                  </span>
                  <p>Tasks verified with evidence</p>
                </div>
                <div>
                  <strong>Next demonstrable outcome</strong>
                  <p>{data.progress.nextOutcome}</p>
                  <small>
                    Updated {date(data.progress.updatedAt)} IST · Synced with
                    PROGRESS.md
                  </small>
                </div>
              </div>
              <div className="milestones">
                {data.progress.milestones.map((m) => (
                  <section className="milestone" key={m.id}>
                    <div className="milestone-label">
                      <span>{m.id}</span>
                      <h2>{m.title}</h2>
                      <p>{m.description}</p>
                    </div>
                    <div className="task-list">
                      {m.tasks.map((t) => (
                        <details key={t.id}>
                          <summary>
                            <span className={`task-indicator ${t.status}`}>
                              {t.status === "verified"
                                ? "✓"
                                : t.status === "blocked"
                                  ? "!"
                                  : "○"}
                            </span>
                            <strong>{t.title}</strong>
                            <Badge value={t.status} />
                          </summary>
                          <div className="task-evidence">
                            {t.blocker && <p>{t.blocker}</p>}
                            {t.evidence.length ? (
                              t.evidence.map((e) => <p key={e}>✓ {e}</p>)
                            ) : (
                              <p>No verification evidence recorded yet.</p>
                            )}
                          </div>
                        </details>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
              <section className="panel">
                <h2>What needs your input</h2>
                <div className="blockers">
                  {data.progress.blockers.map((b) => (
                    <div key={b.title}>
                      <strong>{b.title}</strong>
                      <p>{b.detail}</p>
                    </div>
                  ))}
                </div>
              </section>
              <CapabilityTable rows={data.capabilities} />
            </>
          )}
          {tab === "Applications" && (
            <>
              {app ? (
                <ApplicationDetail
                  app={app}
                  back={() => setSelected(null)}
                  action={action}
                  busy={busy}
                />
              ) : (
                <section className="panel">
                  <div className="toolbar">
                    <label className="search">
                      <span>⌕</span>
                      <input
                        placeholder="Search company, role, or status"
                        aria-label="Search applications"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <div className="segmented">
                      {["table", "board"].map((v) => (
                        <button
                          key={v}
                          className={view === v ? "selected" : ""}
                          onClick={() => setView(v)}
                        >
                          {label(v)}
                        </button>
                      ))}
                    </div>
                  </div>
                  {!visible.length ? (
                    <div className="empty">
                      <h3>
                        {query
                          ? "No matching applications"
                          : "No applications yet"}
                      </h3>
                      <p>
                        {query
                          ? "Try a different company, title, or stage."
                          : "Your tracked applications will appear here after discovery. Try the fixture demo above."}
                      </p>
                    </div>
                  ) : view === "table" ? (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Role & company</th>
                            <th>Fit</th>
                            <th>Status</th>
                            <th>Submitted</th>
                            <th>Next action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visible.map((a) => (
                            <tr key={a.id}>
                              <td>
                                <button
                                  className="role-link"
                                  onClick={() => setSelected(a.id)}
                                >
                                  {a.job.title}
                                </button>
                                <small>
                                  {a.job.company}
                                  {a.fixture ? " · Fixture" : ""}
                                </small>
                              </td>
                              <td>
                                {a.score ?? "—"}
                                {a.score !== null && <small>/100</small>}
                              </td>
                              <td>
                                <Badge value={a.stage} />
                              </td>
                              <td>{date(a.submittedAt)}</td>
                              <td className="next-action">{a.nextAction}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="board">
                      {[
                        "discovered",
                        "preparing",
                        "ready",
                        "needs_input",
                        "submitted",
                        "interview",
                        "rejected",
                        "offer",
                      ].map((s) => (
                        <div className="board-column" key={s}>
                          <h3>
                            {label(s)}{" "}
                            <span>
                              {visible.filter((a) => a.stage === s).length}
                            </span>
                          </h3>
                          {visible
                            .filter((a) => a.stage === s)
                            .map((a) => (
                              <button
                                className="board-card"
                                key={a.id}
                                onClick={() => setSelected(a.id)}
                              >
                                <strong>{a.job.title}</strong>
                                <p>{a.job.company}</p>
                                <small>
                                  {a.fixture ? "Fixture · " : ""}
                                  {a.score ?? "Unscored"}
                                </small>
                              </button>
                            ))}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
          {tab === "Responses" && (
            <Responses
              records={data?.emails ?? []}
              apps={apps}
              action={action}
              busy={busy}
            />
          )}
          {tab === "Sources" && (
            <>
              <section className="panel">
                <h2>Your company boards</h2>
                <p className="muted">
                  Use the company’s board slug, for example the part after
                  jobs.lever.co/. The first check establishes a baseline.
                </p>
                {state?.sources.map((s) => (
                  <div className="source-row" key={s.id}>
                    <div>
                      <strong>{s.company}</strong>
                      <small>
                        {s.platform} · {s.board} · Checked{" "}
                        {date(s.lastCheckedAt)}
                      </small>
                      {s.error && <p className="error-text">{s.error}</p>}
                    </div>
                    <button
                      className="button secondary"
                      onClick={() =>
                        void action({
                          type: "source",
                          source: { ...s, enabled: !s.enabled },
                        })
                      }
                    >
                      {s.enabled ? "Disable" : "Enable"}
                    </button>
                  </div>
                ))}
                <SourceForm action={action} busy={busy} />
              </section>
              {data && <CapabilityTable rows={data.capabilities} />}
            </>
          )}
          {tab === "Setup" && (
            <>
              <section className="panel">
                <h2>Connection & sign-in</h2>
                <p className="muted">
                  Codex uses your existing local ChatGPT sign-in. Supabase keys
                  stay in your local .env file, never in this form.
                </p>
                <LoginForm action={action} busy={busy} />
              </section>
              {state && (
                <>
                  <SettingsForm
                    settings={state.settings}
                    action={action}
                    busy={busy}
                  />
                  <ProfileForm
                    profile={state.profile}
                    action={action}
                    busy={busy}
                  />
                  <section className="panel activation">
                    <h2>Live application readiness</h2>
                    <p>
                      Missing profile fields:{" "}
                      {profileIssues(state.profile).join(", ") || "None"}
                    </p>
                    <p>
                      Dry run reviewed: {state.dryRunReviewed ? "Yes" : "No"} ·
                      Approved employer form recipes:{" "}
                      {
                        (data?.recipes ?? []).filter(
                          (r) =>
                            !r.revoked && Date.parse(r.expires_at) > Date.now(),
                        ).length
                      }
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void action({ type: "activate", acknowledged: true });
                      }}
                    >
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          required
                          disabled={state.mode === "fixture"}
                        />
                        I reviewed a real dry run and want qualifying
                        applications submitted automatically.
                      </label>
                      <div className="button-row">
                        <button
                          className="button"
                          disabled={busy || state.mode === "fixture"}
                        >
                          Enable automatic applications
                        </button>
                        <button
                          className="button secondary"
                          type="button"
                          disabled={busy}
                          onClick={() => void action({ type: "deactivate" })}
                        >
                          Disable automatic applications
                        </button>
                      </div>
                    </form>
                    <p className="small">
                      Requires a complete profile, reviewed dry run, and a
                      current employer-specific form recipe. Only matching forms
                      can submit.
                    </p>
                    {(data?.recipes ?? []).map((r) => (
                      <div className="source-row" key={r.id}>
                        <div>
                          <strong>{r.source_key}</strong>
                          <small>
                            {r.revoked
                              ? "Revoked"
                              : `Expires ${date(r.expires_at)}`}
                          </small>
                        </div>
                        <button
                          className="button secondary"
                          disabled={busy || r.revoked}
                          onClick={() =>
                            void action({ type: "revoke_recipe", id: r.id })
                          }
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </section>
                </>
              )}
            </>
          )}
          <footer>
            First In · Built for your next move.
            <span>
              Private workspace ·{" "}
              {state?.mode === "fixture" ? "Fixture data" : "Supabase"} ·
              Asia/Kolkata
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
}
function Stat({
  title,
  value,
  note,
}: {
  title: string;
  value: string | number;
  note: string;
}) {
  return (
    <div className="stat">
      <span>{title}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}
function CapabilityTable({ rows }: { rows: Capability[] }) {
  return (
    <section className="panel">
      <h2>Platform capabilities</h2>
      <p className="muted">
        Implemented code is not the same as verified employer coverage.
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Platform</th>
              <th>Discovery</th>
              <th>Preparation</th>
              <th>Submission</th>
              <th>Status sync</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} title={r.reason}>
                <td>
                  <strong>{r.name}</strong>
                </td>
                {[r.discovery, r.preparation, r.submission, r.status].map(
                  (v, i) => (
                    <td key={i}>
                      <Badge value={v} />
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function ApplicationDetail({
  app,
  back,
  action,
  busy,
}: {
  app: Application;
  back: () => void;
  action: (x: unknown) => Promise<void>;
  busy: boolean;
}) {
  const [stage, setStage] = useState("interview"),
    [note, setNote] = useState("");
  return (
    <section className="panel">
      <button className="text-button" onClick={back}>
        ← All applications
      </button>
      <div className="detail-heading">
        <div>
          <h2>{app.job.title}</h2>
          <p>
            {app.job.company} · {app.job.location}
            {app.fixture ? " · Controlled fixture" : ""}
          </p>
        </div>
        <Badge value={app.stage} />
      </div>
      <div className="button-row">
        {app.resumePath && (
          <a
            className="button"
            href={`/api/artifact?id=${app.id}`}
            target="_blank"
            rel="noreferrer"
          >
            Open exact resume ↗
          </a>
        )}
        {app.preparation && (
          <a
            className="button secondary"
            href={`/api/artifact?id=${app.id}&kind=preparation`}
            target="_blank"
            rel="noreferrer"
          >
            Open prepared form ↗
          </a>
        )}
        {!app.fixture && app.preparation && !app.preparation.missing.length && (
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => void action({ type: "review", id: app.id })}
          >
            {app.preparation.reviewedAt
              ? "Review recorded"
              : "Mark this dry run reviewed"}
          </button>
        )}
        {!app.fixture && (
          <a
            className="button secondary"
            href={app.job.url}
            target="_blank"
            rel="noreferrer"
          >
            Open job ↗
          </a>
        )}
      </div>
      {!app.fixture && app.preparation?.reviewedAt && (
        <RecipeForm app={app} action={action} busy={busy} />
      )}
      {app.stage === "needs_input" && !app.fixture && (
        <button
          className="button secondary"
          disabled={busy}
          onClick={() => void action({ type: "retry", id: app.id })}
        >
          Recheck after updating profile
        </button>
      )}
      <div className="detail-grid">
        <div>
          <h3>Match rationale</h3>
          {app.reasons.map((r) => (
            <p key={r}>{r}</p>
          ))}
          <p>
            <strong>Next action:</strong> {app.nextAction}
          </p>
          <h3>Answers prepared</h3>
          {Object.entries(app.answers).map(([k, v]) => (
            <p key={k}>
              <strong>{k}:</strong> {v}
            </p>
          ))}
          <h3>Confirmation evidence</h3>
          {app.evidence.length ? (
            app.evidence.map((e, i) => (
              <p key={i}>
                {e.kind}: {e.reference}
              </p>
            ))
          ) : (
            <p>
              No submission confirmation. This application has not been marked
              submitted.
            </p>
          )}
          <h3>Update status</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void action({ type: "status", id: app.id, stage, note });
            }}
          >
            <label>
              Stage
              <select value={stage} onChange={(e) => setStage(e.target.value)}>
                {[
                  "replied",
                  "interview",
                  "rejected",
                  "offer",
                  "withdrawn",
                  "needs_input",
                  "skipped",
                ].map((s) => (
                  <option key={s} value={s}>
                    {label(s)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Note
              <textarea
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What changed?"
              />
            </label>
            <button className="button secondary" disabled={busy}>
              Save status note
            </button>
          </form>
        </div>
        <div>
          <h3>Application timeline</h3>
          <div className="timeline">
            {app.timeline.map((t, i) => (
              <div key={i}>
                <small>
                  {date(t.at)} · {t.actor}
                </small>
                <strong>{label(t.stage)}</strong>
                <p>{t.note}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
function SettingsForm({
  settings,
  action,
  busy,
}: {
  settings: Settings;
  action: (x: unknown) => Promise<void>;
  busy: boolean;
}) {
  const [s, set] = useState(settings);
  return (
    <section className="panel">
      <h2>Application rules</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action({ type: "settings", settings: s });
        }}
      >
        <div className="form-grid">
          {[
            ["threshold", "Minimum fit score", 0, 100],
            ["freshnessHours", "Maximum age (hours)", 1, 168],
            ["dailyLimit", "Daily submission cap", 1, 100],
          ].map(([key, title, min, max]) => (
            <label key={key}>
              {title}
              <input
                type="number"
                required
                min={min}
                max={max}
                value={s[key as keyof Settings] as number}
                onChange={(e) => set({ ...s, [key]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
        <p className="small">
          Daily cap resets at midnight in India. Saving rules disables live mode
          until reviewed again.
        </p>
        <button className="button secondary" disabled={busy}>
          Save rules
        </button>
      </form>
    </section>
  );
}
function ProfileForm({
  profile,
  action,
  busy,
}: {
  profile: Profile;
  action: (x: unknown) => Promise<void>;
  busy: boolean;
}) {
  const [p, set] = useState(profile);
  const [facts, setFacts] = useState(
    profile.facts.map((f) => f.text).join("\n"),
  );
  const [answers, setAnswers] = useState(
    JSON.stringify(profile.answers, null, 2),
  );
  const [error, setError] = useState("");
  return (
    <section className="panel">
      <h2>Your verified profile</h2>
      <p className="muted">
        Only achievements you explicitly verify here can enter generated
        resumes.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          try {
            const parsed = JSON.parse(answers);
            void action({
              type: "profile",
              profile: {
                ...p,
                targetRoles: p.targetRoles.map((x) => x.trim()).filter(Boolean),
                locations: p.locations.map((x) => x.trim()).filter(Boolean),
                answers: parsed,
                facts: facts
                  .split("\n")
                  .filter((x) => x.trim())
                  .map((text, i) => ({
                    id: `fact-${i + 1}`,
                    text,
                    verified: true,
                  })),
              },
            });
            setError("");
          } catch {
            setError(
              "Approved answers must be a JSON object of question keys and text answers.",
            );
          }
        }}
      >
        <div className="form-grid">
          {[
            ["name", "Full name"],
            ["email", "Email"],
            ["phone", "Phone"],
            ["seniority", "Seniority"],
            ["salary", "Salary preference"],
            ["workAuthorization", "Work authorization"],
            ["noticePeriod", "Notice period"],
          ].map(([key, title]) => (
            <label key={key}>
              {title}
              <input
                value={p[key as keyof Profile] as string}
                onChange={(e) => set({ ...p, [key]: e.target.value })}
              />
            </label>
          ))}
          <label>
            Target roles (comma separated)
            <input
              value={p.targetRoles.join(", ")}
              onChange={(e) =>
                set({ ...p, targetRoles: e.target.value.split(",") })
              }
            />
          </label>
          <label>
            Locations (comma separated)
            <input
              value={p.locations.join(", ")}
              onChange={(e) =>
                set({ ...p, locations: e.target.value.split(",") })
              }
            />
          </label>
        </div>
        <label>
          Base resume text
          <textarea
            rows={6}
            value={p.baseResume}
            onChange={(e) => set({ ...p, baseResume: e.target.value })}
          />
        </label>
        <label>
          Verified achievements (one per line)
          <textarea
            rows={5}
            value={facts}
            onChange={(e) => setFacts(e.target.value)}
          />
        </label>
        <label>
          Approved screening answers (JSON)
          <textarea
            rows={3}
            value={answers}
            onChange={(e) => setAnswers(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <label className="checkbox">
          <input type="checkbox" required />I confirm these achievements and
          answers are accurate.
        </label>
        <button className="button" disabled={busy}>
          Save verified profile
        </button>
      </form>
    </section>
  );
}
function SourceForm({
  action,
  busy,
}: {
  action: (x: unknown) => Promise<void>;
  busy: boolean;
}) {
  const [platform, setPlatform] = useState("Greenhouse"),
    [board, setBoard] = useState(""),
    [company, setCompany] = useState("");
  return (
    <form
      className="source-form"
      onSubmit={(e) => {
        e.preventDefault();
        void action({
          type: "source",
          source: {
            id: crypto.randomUUID(),
            platform,
            board,
            company,
            enabled: true,
            baselineAt: null,
            lastCheckedAt: null,
            error: null,
          },
        });
      }}
    >
      <div className="form-grid">
        <label>
          Platform
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
          >
            <option>Greenhouse</option>
            <option>Lever</option>
          </select>
        </label>
        <label>
          Company
          <input
            required
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="Company name"
          />
        </label>
        <label>
          Board slug
          <input
            required
            pattern="[a-zA-Z0-9_-]+"
            value={board}
            onChange={(e) => setBoard(e.target.value)}
            placeholder="company-slug"
          />
        </label>
      </div>
      <button className="button secondary" disabled={busy}>
        Add company board
      </button>
    </form>
  );
}
function LoginForm({
  action,
  busy,
}: {
  action: (x: unknown) => Promise<void>;
  busy: boolean;
}) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void action({ type: "login", email, password }).then(() =>
          setPassword(""),
        );
      }}
    >
      <div className="form-grid">
        <label>
          Supabase owner email
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      </div>
      <div className="button-row">
        <button className="button secondary" disabled={busy}>
          Sign in
        </button>
        <button
          type="button"
          className="text-button"
          onClick={() => void action({ type: "logout" })}
        >
          Sign out
        </button>
      </div>
    </form>
  );
}

function Responses({
  records,
  apps,
  action,
  busy,
}: {
  records: EmailRecord[];
  apps: Application[];
  action: (x: unknown) => Promise<void>;
  busy: boolean;
}) {
  return (
    <section className="panel">
      <h2>Application responses</h2>
      <p className="muted">
        Read-only Gmail tracking. Ambiguous emails and conflicts with your
        manual updates stay here for review.
      </p>
      {records.length ? (
        records.map((record) => (
          <EmailReview
            key={record.id}
            record={record}
            apps={apps}
            action={action}
            busy={busy}
          />
        ))
      ) : (
        <div className="empty">
          <h3>No synced responses yet</h3>
          <p>
            Configure a Google Desktop OAuth client, then run{" "}
            <code>npm run gmail:connect</code> and{" "}
            <code>npm run gmail:sync</code>. Only you can complete Google’s
            consent screen. Setup instructions are in the operations guide.
          </p>
        </div>
      )}
    </section>
  );
}
function EmailReview({
  record,
  apps,
  action,
  busy,
}: {
  record: EmailRecord;
  apps: Application[];
  action: (x: unknown) => Promise<void>;
  busy: boolean;
}) {
  const [id, setId] = useState(record.application_id ?? ""),
    [stage, setStage] = useState("");
  return (
    <details className="email-record">
      <summary>
        <strong>{record.data.subject || "(No subject)"}</strong>
        <Badge value={record.needs_review ? "needs_input" : "verified"} />
        <small>
          {record.data.from} · {date(record.data.receivedAt)}
        </small>
      </summary>
      <p className="small">{record.data.association?.reason}</p>
      <pre className="email-body">{record.data.text.slice(0, 10000)}</pre>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action({
            type: "email_link",
            id: record.id,
            applicationId: id,
            ...(stage ? { stage } : {}),
          });
        }}
      >
        <div className="form-grid">
          <label>
            Link to application
            <select required value={id} onChange={(e) => setId(e.target.value)}>
              <option value="">Choose an application</option>
              {apps
                .filter((a) => !a.fixture)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.job.company} · {a.job.title}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Optional status update
            <select value={stage} onChange={(e) => setStage(e.target.value)}>
              <option value="">Keep current status</option>
              {[
                "submitted",
                "replied",
                "interview",
                "rejected",
                "offer",
                "withdrawn",
              ].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button className="button secondary" disabled={busy}>
          Save reviewed association
        </button>
      </form>
    </details>
  );
}

function RecipeForm({
  app,
  action,
  busy,
}: {
  app: Application;
  action: (x: unknown) => Promise<void>;
  busy: boolean;
}) {
  const [submit, setSubmit] = useState(""),
    [selector, setSelector] = useState(""),
    [text, setText] = useState("");
  return (
    <details className="email-record">
      <summary>
        <strong>Approve this employer’s form template</strong>
      </summary>
      <p className="muted">
        Advanced setup after inspecting a real form. Bind a submit control and
        an exact confirmation marker to the reviewed form fingerprint. Do not
        guess these values. Approval expires in 30 days and does not activate
        submissions by itself.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action({
            type: "approve_recipe",
            applicationId: app.id,
            submitSelector: submit,
            confirmationSelector: selector,
            confirmationText: text,
          });
        }}
      >
        <div className="form-grid">
          <label>
            Observed submit CSS selector
            <input
              required
              value={submit}
              onChange={(e) => setSubmit(e.target.value)}
            />
          </label>
          <label>
            Observed confirmation CSS selector
            <input
              required
              value={selector}
              onChange={(e) => setSelector(e.target.value)}
            />
          </label>
        </div>
        <label>
          Exact confirmation text
          <input
            required
            minLength={10}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label className="checkbox">
          <input type="checkbox" required />I verified these controls and
          reviewed this prepared application.
        </label>
        <button className="button secondary" disabled={busy}>
          Approve employer template
        </button>
      </form>
    </details>
  );
}
