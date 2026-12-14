import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
// Real PostgreSQL tables, PL/pgSQL and RLS. auth/storage/pgmq are minimal Supabase shims.
// This does NOT certify Supabase extension deployment or queue visibility semantics.
const owner = "11111111-1111-4111-8111-111111111111",
  other = "22222222-2222-4222-8222-222222222222";
const db = new PGlite();
await db.exec(
  `create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;create schema storage;create table storage.buckets(id text primary key,name text,public boolean);create table storage.objects(id uuid, bucket_id text,name text);alter table storage.objects enable row level security;create function storage.foldername(text) returns text[] language sql as $$select string_to_array($1,'/')$$;create schema pgmq;create type pgmq.message_record as(msg_id bigint,read_ct integer,enqueued_at timestamptz,vt timestamptz,message jsonb);create table pgmq.messages(id bigint generated always as identity,message jsonb);create function pgmq.create(text) returns void language sql as $$select$$;create function pgmq.send(text,jsonb) returns bigint language sql as $$insert into pgmq.messages(message) values($2) returning id$$;create function pgmq.read(text,integer,integer) returns setof pgmq.message_record language sql as $$select id,1,now(),now(),message from pgmq.messages limit $3$$;create function pgmq.archive(text,bigint) returns boolean language sql as $$delete from pgmq.messages where id=$2 returning true$$;`,
);
const migration = (
  await readFile("supabase/migrations/202611110001_core.sql", "utf8")
).replace("create extension if not exists pgmq;", "");
await db.exec(migration);
await db.exec(
  `insert into auth.users values('${owner}'),('${other}');insert into profiles values('${owner}','{}',now()),('${other}','{}',now());insert into settings(owner_id,data,live_enabled,dry_run_reviewed) values('${owner}','{"threshold":60,"freshnessHours":24,"dailyLimit":1}',true,true);insert into connector_verifications(owner_id,source_key,evidence) values('${owner}','Lever','Controlled database test');`,
);
function application(id: string, score = 80) {
  return {
    id,
    fixture: false,
    score,
    stage: "ready",
    job: {
      source: "Lever",
      timestampConfidence: "verified",
      postedAt: new Date().toISOString(),
      baseline: false,
      repost: false,
    },
  };
}
async function insert(id: string, score = 80) {
  await db.query(
    "insert into applications(id,owner_id,source_key,stage,data) values($1,$2,$3,$4,$5)",
    [id, owner, id, "ready", JSON.stringify(application(id, score))],
  );
}
test("migration executes against embedded PostgreSQL with declared Supabase shims", async () => {
  const result = await db.query<{ count: number }>(
    "select count(*)::int as count from information_schema.tables where table_schema='public'",
  );
  assert.ok(result.rows[0].count >= 12);
});
test("RLS exposes only owner rows and blocks direct writes and submission RPC", async () => {
  await db.exec(`set role authenticated;set request.jwt.claim.sub='${owner}';`);
  try {
    const r = await db.query<{ owner_id: string }>(
      "select owner_id from profiles",
    );
    assert.deepEqual(
      r.rows.map((x) => x.owner_id),
      [owner],
    );
    await assert.rejects(
      db.query(`update settings set live_enabled=true`),
      /permission denied/,
    );
    await assert.rejects(
      db.query(
        `select reserve_submission('${owner}','33333333-3333-4333-8333-333333333333')`,
      ),
      /permission denied/,
    );
  } finally {
    await db.exec("reset role");
  }
});
test("queue enqueue deduplicates until acknowledgement", async () => {
  const a = await db.query<{ id: number }>(
    "select enqueue_work($1,$2,$3) as id",
    [owner, "evaluate", "one"],
  );
  const b = await db.query<{ id: number }>(
    "select enqueue_work($1,$2,$3) as id",
    [owner, "evaluate", "one"],
  );
  assert.equal(a.rows[0].id, b.rows[0].id);
  await db.query("select ack_work($1)", [a.rows[0].id]);
  const c = await db.query<{ id: number }>(
    "select enqueue_work($1,$2,$3) as id",
    [owner, "evaluate", "one"],
  );
  assert.notEqual(c.rows[0].id, a.rows[0].id);
});
test("worker lease excludes second worker and supports renewal", async () => {
  const l1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    l2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const lease = async (id: string) =>
    (
      await db.query<{ ok: boolean }>("select acquire_worker($1,$2) as ok", [
        owner,
        id,
      ])
    ).rows[0].ok;
  assert.equal(await lease(l1), true);
  assert.equal(await lease(l2), false);
  assert.equal(await lease(l1), true);
});
test("daily cap reserves only one application and preserves uncertain capacity", async () => {
  const a = "33333333-3333-4333-8333-333333333333",
    b = "44444444-4444-4444-8444-444444444444";
  await insert(a);
  await insert(b);
  const results = await Promise.allSettled([
    db.query("select reserve_submission($1,$2)", [owner, a]),
    db.query("select reserve_submission($1,$2)", [owner, b]),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const count = await db.query<{ count: number }>(
    "select count(*)::int as count from submission_reservations",
  );
  assert.equal(count.rows[0].count, 1);
  await assert.rejects(
    db.query("select reserve_submission($1,$2)", [owner, b]),
    /limit/,
  );
});
test("pause blocks new reservation", async () => {
  await db.query("update settings set paused=true where owner_id=$1", [owner]);
  await assert.rejects(
    db.query("select reserve_submission($1,$2)", [
      owner,
      "44444444-4444-4444-8444-444444444444",
    ]),
    /disabled/,
  );
  await db.query("update settings set paused=false where owner_id=$1", [owner]);
});
test("below threshold is rejected before reserving", async () => {
  const id = "55555555-5555-4555-8555-555555555555";
  await insert(id, 59);
  await assert.rejects(
    db.query("select reserve_submission($1,$2)", [owner, id]),
    /threshold/,
  );
});
test("application history is persisted atomically and duplicate saves do not duplicate events", async () => {
  const id = "66666666-6666-4666-8666-666666666666";
  const at = new Date().toISOString();
  const data = {
    ...application(id),
    job: { ...application(id).job, id: "history" },
    createdAt: at,
    submittedAt: null,
    answers: { name: "Demo" },
    resumePath: "one.pdf",
    timeline: [{ at, stage: "ready", actor: "worker", note: "Prepared" }],
    evidence: [],
  };
  await db.query("select save_application($1,$2)", [
    owner,
    JSON.stringify(data),
  ]);
  await db.query("select save_application($1,$2)", [
    owner,
    JSON.stringify(data),
  ]);
  let events = await db.query<{ count: number }>(
    "select count(*)::int as count from status_events where application_id=$1",
    [id],
  );
  assert.equal(events.rows[0].count, 1);
  await assert.rejects(
    db.query("select save_application($1,$2)", [other, JSON.stringify(data)]),
    /ownership/,
  );
  const submitted = {
    ...data,
    stage: "submitted",
    submittedAt: at,
    evidence: [{ kind: "confirmation", reference: "test-confirmation", at }],
  };
  await db.query("select save_application($1,$2)", [
    owner,
    JSON.stringify(submitted),
  ]);
  await assert.rejects(
    db.query("select save_application($1,$2)", [
      owner,
      JSON.stringify({ ...submitted, resumePath: "replacement.pdf" }),
    ]),
    /immutable/,
  );
});
test("stale saves cannot overwrite concurrent manual history", async () => {
  const id = "77777777-7777-4777-8777-777777777777";
  const at = new Date().toISOString();
  const original = {
    ...application(id),
    job: { ...application(id).job, id: "concurrency" },
    createdAt: at,
    submittedAt: null,
    answers: {},
    resumePath: null,
    manualOverride: false,
    timeline: [{ at, stage: "ready", actor: "worker", note: "Prepared" }],
    evidence: [],
  };
  await db.query("select save_application($1,$2)", [
    owner,
    JSON.stringify(original),
  ]);
  const manual = {
    ...original,
    stage: "needs_input",
    manualOverride: true,
    timeline: [
      ...original.timeline,
      { at, stage: "needs_input", actor: "user", note: "Manual review" },
    ],
  };
  await db.query("select save_application($1,$2)", [
    owner,
    JSON.stringify(manual),
  ]);
  const stale = {
    ...original,
    stage: "skipped",
    timeline: [
      ...original.timeline,
      { at, stage: "skipped", actor: "worker", note: "Stale update" },
    ],
  };
  await assert.rejects(
    db.query("select save_application($1,$2)", [owner, JSON.stringify(stale)]),
    /Stale/,
  );
});
test("live migration requires employer approval and profile updates disable activation", async () => {
  await db.exec(
    await readFile(
      "supabase/migrations/202611120002_live_workflow.sql",
      "utf8",
    ),
  );
  await assert.rejects(
    db.query("select activate_live($1)", [owner]),
    /reviewed/,
  );
  const id = "88888888-8888-4888-8888-888888888888";
  const fingerprint = "a".repeat(64);
  const data = {
    ...application(id),
    job: { ...application(id).job, url: "https://jobs.lever.co/example/job" },
    preparation: {
      fingerprint,
      missing: [],
      reviewedAt: new Date().toISOString(),
    },
  };
  await db.query(
    "insert into applications(id,owner_id,source_key,stage,data) values($1::uuid,$2,$1::text,'ready',$3)",
    [id, owner, JSON.stringify(data)],
  );
  await db.query(
    "update settings set dry_run_reviewed=true, data='{\"dailyLimit\":25}' where owner_id=$1",
    [owner],
  );
  await assert.rejects(db.query("select activate_live($1)", [owner]), /recipe/);
  await db.query(
    `insert into portal_recipes values('99999999-9999-4999-8999-999999999999',$1,'jobs.lever.co/example',$2,'button','#confirmation','Application received',$3,now(),now()+interval '1 day',false)`,
    [owner, fingerprint, id],
  );
  await db.query("select activate_live($1)", [owner]);
  await db.query(
    `update applications set data=jsonb_set(data,'{job,url}','"https://jobs.lever.co/other/job"') where id=$1`,
    [id],
  );
  await assert.rejects(
    db.query("select reserve_submission($1,$2)", [owner, id]),
    /recipe/,
  );
  await db.query(
    `update applications set data=jsonb_set(data,'{job,url}','"https://jobs.lever.co/example/job"') where id=$1`,
    [id],
  );
  await db.query("update portal_recipes set revoked=true");
  await assert.rejects(
    db.query("select reserve_submission($1,$2)", [owner, id]),
    /recipe/,
  );
  await db.query("update portal_recipes set revoked=false");
  assert.equal(
    (
      await db.query<{ ok: boolean }>(
        "select reserve_submission($1,$2) as ok",
        [owner, id],
      )
    ).rows[0].ok,
    true,
  );
  await db.query("select save_profile($1,$2)", [owner, "{}"]);
  assert.equal(
    (
      await db.query<{ live_enabled: boolean }>(
        "select live_enabled from settings where owner_id=$1",
        [owner],
      )
    ).rows[0].live_enabled,
    false,
  );
});
