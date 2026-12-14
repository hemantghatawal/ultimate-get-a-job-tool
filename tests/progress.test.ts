import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { renderProgress } from "../scripts/progress";
test("checklist exactly matches canonical progress and verified tasks have evidence", async () => {
  const p = JSON.parse(await readFile("docs/progress.json", "utf8"));
  assert.equal(await readFile("PROGRESS.md", "utf8"), renderProgress(p));
  for (const m of p.milestones)
    for (const t of m.tasks) {
      assert.ok(
        ["verified", "in_progress", "blocked", "not_started"].includes(
          t.status,
        ),
      );
      if (t.status === "verified") assert.ok(t.evidence.length > 0);
      if (t.status === "blocked") assert.ok(t.blocker);
    }
});
