import { NextRequest, NextResponse } from "next/server";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { state, identity, sameOrigin } from "../server";
import { rootDir } from "../../../../../packages/database/src/local";
export async function GET(req: NextRequest) {
  try {
    sameOrigin(req);
    const current = await state();
    const app = current.applications.find(
      (a) => a.id === req.nextUrl.searchParams.get("id"),
    );
    const screenshot = req.nextUrl.searchParams.get("kind") === "preparation";
    const artifact = screenshot
      ? app?.preparation?.screenshotPath
      : app?.resumePath;
    if (!artifact) throw Error("Artifact not found");
    const mime = screenshot ? "image/png" : "application/pdf";
    const { db } = await identity();
    if (db) {
      const { data, error } = await db.storage
        .from(screenshot ? "application-evidence" : "resumes")
        .download(artifact);
      if (error) throw error;
      return new NextResponse(data, {
        headers: { "Content-Type": mime, "Cache-Control": "no-store" },
      });
    }
    const actual = await realpath(artifact);
    const root = await realpath(path.join(rootDir(), ".runtime/artifacts"));
    if (
      !actual.startsWith(root + path.sep) ||
      !actual.endsWith(screenshot ? ".png" : ".pdf")
    )
      throw Error("Invalid artifact path");
    return new NextResponse(new Uint8Array(await readFile(actual)), {
      headers: {
        "Content-Type": mime,
        "Content-Disposition": screenshot
          ? 'inline; filename="prepared.png"'
          : 'inline; filename="resume.pdf"',
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Artifact unavailable" },
      { status: 404 },
    );
  }
}
