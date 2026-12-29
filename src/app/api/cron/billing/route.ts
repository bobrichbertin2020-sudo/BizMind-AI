import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { refreshPayment } from "@/lib/payments/service";
import { isBillingEnabled } from "@/lib/billing/switch";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

/**
 * Daily safety net:
 *  - re-checks payments still waiting (or timed out in the last day) with the network
 *  - marks paid plans as INACTIVE once their 3-day grace period is over
 * Does nothing in free mode (payments off), so nothing changes until they're back on.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const svc = createServiceClient();
  if (!(await isBillingEnabled(svc))) return NextResponse.json({ skipped: "payments are off" });
  try {
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { data: open } = await svc.from("payments").select("id")
      .in("status", ["PENDING", "FAILED"]).gte("created_at", since).order("created_at").limit(100);
    let checked = 0;
    for (const p of open ?? []) {
      await refreshPayment(svc, p.id, { force: true }).catch((e) => console.error("[cron/billing]", p.id, (e as Error).message));
      checked++;
    }

    const graceEnd = new Date(Date.now() - 3 * 24 * 3600_000).toISOString();
    const { data: ended } = await svc.from("subscriptions").update({ status: "INACTIVE" })
      .in("status", ["ACTIVE", "PAST_DUE"]).lt("expires_at", graceEnd).select("id");
    const { data: pastDue } = await svc.from("subscriptions").update({ status: "PAST_DUE" })
      .eq("status", "ACTIVE").lt("expires_at", new Date().toISOString()).select("id");

    return NextResponse.json({ checked, ended: ended?.length ?? 0, past_due: pastDue?.length ?? 0 });
  } catch (e) {
    console.error("[cron/billing]", e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
