import {
  mkdir,
  readFile,
  writeFile,
  rename,
  open,
  unlink,
  stat,
} from "node:fs/promises";
import path from "node:path";
import {
  Snapshot,
  initialState,
  type Snapshot as State,
} from "../../domain/src/index";
export function rootDir() {
  return process.cwd().endsWith("/apps/web")
    ? path.resolve(process.cwd(), "../..")
    : process.cwd();
}
export const runtimeDir = () => path.join(rootDir(), ".runtime");
export async function readLocal(): Promise<State> {
  try {
    return Snapshot.parse(
      JSON.parse(
        await readFile(path.join(runtimeDir(), "fixture.json"), "utf8"),
      ),
    );
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return initialState();
    throw e;
  }
}
export async function updateLocal(
  change: (state: State) => State | Promise<State>,
): Promise<State> {
  await mkdir(runtimeDir(), { recursive: true, mode: 0o700 });
  const lock = path.join(runtimeDir(), "fixture.lock");
  let fd;
  for (let i = 0; i < 100; i++) {
    try {
      fd = await open(lock, "wx", 0o600);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  if (!fd) throw Error("Fixture store busy; retry");
  try {
    const next = Snapshot.parse(await change(await readLocal()));
    if (next.mode !== "fixture") throw Error("Local storage is fixture-only");
    const tmp = path.join(runtimeDir(), `fixture.${crypto.randomUUID()}.tmp`);
    await writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    await rename(tmp, path.join(runtimeDir(), "fixture.json"));
    return next;
  } finally {
    await fd.close();
    await unlink(lock);
  }
}
