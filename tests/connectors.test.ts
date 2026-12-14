import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalize,
  duplicateKind,
  capabilities,
} from "../packages/connectors/src/index";
const source = {
  id: "board",
  platform: "Greenhouse" as const,
  company: "Test",
  board: "test",
  enabled: true,
  baselineAt: null,
  lastCheckedAt: null,
  error: null,
};
const payload = {
  jobs: [
    {
      id: 1,
      title: "Frontend Engineer",
      absolute_url: "https://boards.greenhouse.io/test/jobs/1",
      content: "React",
      location: { name: "Remote" },
      updated_at: new Date().toISOString(),
    },
  ],
};
test("Greenhouse updated_at never becomes publication time", () => {
  const [j] = normalize(source, payload, true);
  assert.equal(j.postedAt, null);
  assert.equal(j.timestampConfidence, "unknown");
  assert.equal(j.baseline, true);
});
test("Lever parsing preserves unknown publication date", () => {
  const [j] = normalize(
    { ...source, platform: "Lever" },
    [
      {
        id: "abc",
        text: "Engineer",
        hostedUrl: "https://jobs.lever.co/test/abc",
        categories: { location: "Remote" },
        descriptionPlain: "Job description",
      },
    ],
    false,
  );
  assert.equal(j.postedAt, null);
  assert.equal(j.description, "Job description");
});
test("exact and ambiguous duplicates distinguished", () => {
  const [j] = normalize(source, payload, false);
  assert.equal(duplicateKind(j, [j]), "exact");
  assert.equal(
    duplicateKind({ ...j, id: "other", sourceId: "other", source: "Lever" }, [
      j,
    ]),
    "ambiguous",
  );
  assert.equal(
    duplicateKind(
      {
        ...j,
        id: "other",
        sourceId: "other",
        title: "Different",
        company: "Elsewhere",
      },
      [j],
    ),
    null,
  );
});
test("no production submissions falsely advertised as verified", () =>
  assert.ok(capabilities.every((c) => c.submission !== "verified")));
import { publicationDate } from "../packages/connectors/src/publication";
test("only matching JobPosting datePosted establishes freshness", () => {
  const [j] = normalize(source, payload, false);
  const html = (data: unknown) =>
    `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
  assert.equal(
    publicationDate(
      html({
        "@type": "JobPosting",
        title: j.title,
        url: j.url,
        datePosted: "2026-11-11T02:00:00Z",
      }),
      j,
    ),
    "2026-11-11T02:00:00.000Z",
  );
  assert.equal(
    publicationDate(
      html({
        "@type": "JobPosting",
        title: j.title,
        url: j.url,
        dateModified: "2026-11-11",
      }),
      j,
    ),
    null,
  );
  assert.equal(
    publicationDate(
      html({
        "@type": "JobPosting",
        title: "Different job",
        url: j.url,
        datePosted: "2026-11-11",
      }),
      j,
    ),
    null,
  );
  assert.equal(
    publicationDate(
      html({
        "@type": "JobPosting",
        title: j.title,
        url: "https://wrong.example",
        datePosted: "2026-11-11",
      }),
      j,
    ),
    null,
  );
});
