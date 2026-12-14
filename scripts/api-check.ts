import assert from "node:assert/strict";
const base = "http://127.0.0.1:3000";
const get = () => fetch(base + "/api/state").then((r) => r.json());
const post = (body: unknown, origin = base) =>
  fetch(base + "/api/action", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin },
    body: JSON.stringify(body),
  });
const original = await get();
assert.equal(
  original.state.mode,
  "fixture",
  "Only run smoke checks in fixture mode",
);
assert.equal(
  (await post({ type: "pause", paused: true }, "https://untrusted.example"))
    .status,
  400,
);
assert.equal((await post({ type: "pause", paused: true })).status, 200);
assert.equal((await get()).state.settings.paused, true);
assert.equal(
  (await post({ type: "pause", paused: original.state.settings.paused }))
    .status,
  200,
);
assert.equal((await post({ type: "demo" })).status, 200);
const state = (await get()).state;
const app = state.applications.find((a: any) => a.fixture);
assert.equal(app.stage, "ready");
assert.equal(app.submittedAt, null);
const pdf = await fetch(base + "/api/artifact?id=" + app.id);
assert.equal(pdf.headers.get("content-type"), "application/pdf");
assert.equal(
  new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 4)),
  "%PDF",
);
assert.equal((await post({ type: "activate" })).status, 400);
assert.equal((await post({ type: "activate", acknowledged: true })).status, 400);
assert.equal(
  (
    await post({
      type: "status",
      id: app.id,
      stage: "submitted",
      note: "Cannot falsely submit",
    })
  ).status,
  400,
);
assert.equal((await fetch(base + "/api/artifact?id=missing")).status, 404);
console.log(
  "API smoke checks passed: fixture pipeline, PDF response, pause persistence, origin rejection, activation guard, evidence guard, missing artifact.",
);
