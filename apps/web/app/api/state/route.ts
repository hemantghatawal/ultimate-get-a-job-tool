import { NextRequest, NextResponse } from "next/server";
import { state, progress, sameOrigin, identity } from "../server";
import { capabilities } from "../../../../../packages/connectors/src/index";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  try {
    sameOrigin(req);
    const { db, owner } = await identity();
    const mail = db
      ? await db
          .from("email_messages")
          .select("id,provider_id,application_id,needs_review,data")
          .eq("owner_id", owner!)
          .order("id")
          .limit(200)
      : { data: [], error: null };
    if (mail.error) throw mail.error;
    const recipes = db
      ? await db.from("portal_recipes").select("*").eq("owner_id", owner!)
      : { data: [], error: null };
    if (recipes.error) throw recipes.error;
    return NextResponse.json(
      {
        recipes: recipes.data,
        emails: mail.data,
        state: await state(),
        progress: await progress(),
        capabilities,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return NextResponse.json(
      { error: (e as Error).message, progress: await progress(), capabilities },
      { status: 401 },
    );
  }
}
