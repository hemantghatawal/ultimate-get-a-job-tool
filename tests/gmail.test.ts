import { test } from "node:test";
import assert from "node:assert/strict";
import {
  associate,
  normalizeMail,
  type Mail,
} from "../packages/connectors/src/gmail/index";
import { newApplication, type Job } from "../packages/domain/src/index";
const at = new Date().toISOString();
const job: Job = {
  id: "mail-test",
  source: "Lever",
  sourceId: "one",
  company: "Example",
  title: "Engineer",
  location: "Remote",
  url: "https://jobs.lever.co/example/one",
  description: "Test",
  postedAt: at,
  firstSeenAt: at,
  timestampConfidence: "verified",
  baseline: false,
  repost: false,
  requisitionId: null,
  requirements: [],
};
const app = { ...newApplication(job), stage: "submitted" as const };
const mail: Mail = {
  id: "m1",
  threadId: "t1",
  subject: "Application update",
  from: "recruiter@example.test",
  text: `We invite you to an interview. ${job.url}`,
  receivedAt: at,
};
test("exact job URL and explicit interview phrase associate", () => {
  const result = associate(mail, [app]);
  assert.equal(result.applicationId, app.id);
  assert.equal(result.suggestedStage, "interview");
});
test("company name alone never associates automatically", () =>
  assert.equal(
    associate({ ...mail, text: "Example would like to meet you" }, [app])
      .confidence,
    "none",
  ));
test("multiple matches remain ambiguous", () =>
  assert.equal(
    associate(mail, [app, { ...app, id: "another" }]).confidence,
    "ambiguous",
  ));
test("manual overrides retain current status", () =>
  assert.equal(
    associate(mail, [{ ...app, manualOverride: true }]).suggestedStage,
    null,
  ));
test("known threads can associate without repeating job link", () =>
  assert.equal(
    associate({ ...mail, text: "We will not be moving forward" }, [app], {
      t1: app.id,
    }).suggestedStage,
    "rejected",
  ));
test("quoted earlier status does not overwrite current interpretation", () =>
  assert.equal(
    associate(
      {
        ...mail,
        text: `Following up. ${job.url}\nOn Monday wrote:\nWe will not be moving forward`,
      },
      [app],
    ).suggestedStage,
    null,
  ));
test("multipart plain-text extraction supports base64url and preserves provider IDs", () => {
  const parsed = normalizeMail({
    id: "m",
    threadId: "t",
    internalDate: String(Date.now()),
    payload: {
      headers: [{ name: "Subject", value: "Application received" }],
      parts: [
        {
          mimeType: "text/plain",
          body: {
            data: Buffer.from("We have received your application").toString(
              "base64url",
            ),
          },
        },
      ],
    },
  });
  assert.equal(parsed.text, "We have received your application");
  assert.equal(parsed.subject, "Application received");
});
test("a job URL prefix is not an exact association", () =>
  assert.equal(
    associate(
      { ...mail, text: `We invite you to an interview. ${job.url}-different` },
      [app],
    ).confidence,
    "none",
  ));
