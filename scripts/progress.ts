import { readFile, writeFile } from "node:fs/promises";
export function renderProgress(p: any) {
  return (
    `# Project progress\n\nUpdated: ${p.updatedAt}\n\nCurrent milestone: **${p.currentMilestone}**\n\nNext: ${p.nextOutcome}\n\nOpen the local dashboard at http://127.0.0.1:3000 and select Project progress.\n\n` +
    p.milestones
      .map(
        (m: any) =>
          `## ${m.id} · ${m.title}\n\n${m.description}\n\n` +
          m.tasks
            .map(
              (t: any) =>
                `- [${t.status === "verified" ? "x" : " "}] **${t.title}** — ${t.status.replaceAll("_", " ")}${t.blocker ? `\n  - Blocker: ${t.blocker}` : ""}${t.evidence.map((e: string) => `\n  - Evidence: ${e}`).join("")}`,
            )
            .join("\n"),
      )
      .join("\n\n") +
    "\n\n## Setup needed\n\n" +
    p.blockers.map((b: any) => `- **${b.title}:** ${b.detail}`).join("\n") +
    "\n"
  );
}
if (process.argv[1]?.endsWith("/progress.ts")) {
  const p = JSON.parse(await readFile("docs/progress.json", "utf8"));
  await writeFile("PROGRESS.md", renderProgress(p));
  console.log("PROGRESS.md regenerated from docs/progress.json");
}
