import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { renderResume } from "../packages/resumes/src/index";
import { Profile } from "../packages/domain/src/index";
const profile = Profile.parse(
  JSON.parse(await readFile("fixtures/profile.json", "utf8")),
);
test("PDF contains selected exact facts and has a readable page", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "resume-test-"));
  try {
    const result = await renderResume(
      profile,
      { score: 80, reasons: ["test"], gaps: [], selectedFactIds: ["react"] },
      dir,
    );
    const pdf = await PDFDocument.load(await readFile(result.file));
    assert.equal(pdf.getPageCount(), 1);
    assert.ok(result.text.includes("Built accessible React"));
    assert.ok(!result.text.includes("Implemented TypeScript"));
    assert.match(result.hash, /^[a-f0-9]{64}$/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("long content paginates rather than clipping vertically", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "resume-test-"));
  try {
    const p = {
      ...profile,
      facts: Array.from({ length: 25 }, (_, i) => ({
        id: String(i),
        verified: true,
        text: "Verified experience building reliable interfaces. ".repeat(12),
      })),
    };
    const r = await renderResume(
      p,
      {
        score: 80,
        reasons: ["test"],
        gaps: [],
        selectedFactIds: p.facts.map((f) => f.id),
      },
      dir,
    );
    assert.ok(r.pages > 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
