import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { processResearchJobs } from "@/lib/research/worker";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** Daily: runs queued research jobs (crawl / reindex / extract insights). */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const jobs = await processResearchJobs(createServiceClient(), 5);
    return NextResponse.json({ processed: jobs.length, jobs });
  } catch (e) {
    console.error("[cron/research]", e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
