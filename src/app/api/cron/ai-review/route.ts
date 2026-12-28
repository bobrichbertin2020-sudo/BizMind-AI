import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { runAiReview } from "@/lib/ai/learning";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** Weekly: turns 👎 feedback into an Update proposal for an admin (Vercel Cron, see vercel.json). */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await runAiReview(createServiceClient(), { origin: "auto" });
    return NextResponse.json(result);
  } catch (e) {
    console.error("[cron/ai-review]", e);
    return NextResponse.json({ status: "failed", error: (e as Error).message }, { status: 500 });
  }
}
