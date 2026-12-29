import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { isEmailConfigured, isUndeliverable, sendEmail } from "@/lib/email/send";
import { buildNotificationEmail } from "@/lib/email/notification-email";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const BATCH = 40;
const GAP_MS = 550; // stay under the email service's limit (2 a second)

/**
 * Sends the notifications waiting for email (migration 033). The database calls this
 * every minute while something is waiting; it can also be called by hand with the cron secret.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isEmailConfigured()) return NextResponse.json({ error: "Email is not set up (SMTP settings missing)" }, { status: 503 });

  const svc = createServiceClient();
  const { data: rows, error } = await svc.rpc("claim_notification_emails", { p_limit: BATCH });
  if (error) {
    console.error("[cron/notification-emails] claim", error.message);
    return NextResponse.json({ error: "Could not read the queue" }, { status: 500 });
  }

  const base = new URL(request.url).origin.startsWith("http://localhost") && process.env.NEXT_PUBLIC_APP_URL
    ? process.env.NEXT_PUBLIC_APP_URL
    : new URL(request.url).origin;
  const sent: string[] = [], failed: string[] = [], skipped: string[] = [];

  for (const [i, r] of (rows ?? []).entries()) {
    if (isUndeliverable(r.email)) { skipped.push(r.id); continue; }
    try {
      if (i > 0) await new Promise((res) => setTimeout(res, GAP_MS));
      const mail = buildNotificationEmail(r, { fullName: r.full_name, language: r.language }, base);
      await sendEmail({ to: r.email!, ...mail });
      sent.push(r.id);
    } catch (e) {
      console.error("[cron/notification-emails] send", r.id, (e as Error).message);
      failed.push(r.id);
    }
  }

  const { error: finishError } = await svc.rpc("finish_notification_emails", { p_sent: sent, p_failed: failed, p_skipped: skipped });
  if (finishError) console.error("[cron/notification-emails] finish", finishError.message);

  return NextResponse.json({ sent: sent.length, failed: failed.length, skipped: skipped.length });
}
