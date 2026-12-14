import { spawnSync } from "node:child_process";
import { configuration } from "../packages/database/src/index";
const c = configuration();
console.log(`Mode: ${c.APP_MODE}`);
console.log(`Node: ${process.version}`);
for (const args of [["--version"], ["login", "status"]]) {
  const result = spawnSync("codex", args, { encoding: "utf8" });
  console.log(
    result.status === 0
      ? (result.stdout || result.stderr).trim()
      : "Codex unavailable or not authenticated",
  );
}
console.log(
  `Supabase: ${c.SUPABASE_URL && c.OWNER_ID ? "configured; run migration checks" : "not configured (fixture preview remains available)"}`,
);
console.log(
  "Lever submission implementation available; a reviewed employer recipe and explicit activation are required.",
);
