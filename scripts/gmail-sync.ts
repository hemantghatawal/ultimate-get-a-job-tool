import { configuration, serviceClient } from "../packages/database/src/index";
import { syncGmail } from "../apps/worker/src/gmail";
const c = configuration();
if (c.APP_MODE === "fixture" || !c.OWNER_ID)
  throw Error(
    "Configure Supabase and dry-run mode before syncing personal email.",
  );
try {
  console.log(
    `Imported ${await syncGmail(serviceClient(), c.OWNER_ID)} application-related messages.`,
  );
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
