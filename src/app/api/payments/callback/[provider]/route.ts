import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import { refreshPayment } from "@/lib/payments/service";
import type { Json } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROVIDERS = { mtn: "MTN_MOMO", airtel: "AIRTEL_MONEY" } as const;

/**
 * MTN and Airtel call this when a payment finishes. The message itself is never trusted:
 * it only tells us which payment to re-check, and the status comes from the network's API.
 * Every message is stored once in payment_webhook_events.
 */
async function handle(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider: slug } = await params;
  const provider = PROVIDERS[slug as keyof typeof PROVIDERS];
  if (!provider) return NextResponse.json({ error: "Unknown provider" }, { status: 404 });

  const text = await request.text().catch(() => "");
  if (text.length > 20_000) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let payload: Record<string, unknown> = {};
  try { payload = text ? JSON.parse(text) : {}; } catch { payload = { raw: text.slice(0, 2000) }; }

  // MTN: { externalId, status, financialTransactionId } (our payment id is externalId and X-Reference-Id)
  // Airtel: { transaction: { id, status_code, airtel_money_id } } (our payment id is transaction.id)
  const tx = (payload.transaction ?? {}) as Record<string, unknown>;
  const ref = String(payload.externalId ?? payload.referenceId ?? tx.id ?? request.headers.get("x-reference-id") ?? "");
  const status = String(payload.status ?? tx.status_code ?? tx.status ?? "unknown");

  const svc = createServiceClient();
  const eventId = `${ref || "no-ref"}:${status}`;
  const { data: event, error } = await svc.from("payment_webhook_events").insert({
    provider, event_type: `payment.${status.toLowerCase()}`, event_id: eventId, payload: payload as Json,
  }).select("id").maybeSingle();
  if (error && error.code === "23505") return NextResponse.json({ ok: true, duplicate: true }); // already handled

  let problem: string | null = null;
  if (!z.string().uuid().safeParse(ref).success) {
    problem = "No payment reference in the message";
  } else {
    const { data: pay } = await svc.from("payments").select("id, provider").eq("id", ref).maybeSingle();
    if (!pay || pay.provider !== provider) problem = "Unknown payment";
    else {
      try { await refreshPayment(svc, ref, { force: true }); }
      catch (e) { problem = (e as Error).message.slice(0, 300); }
    }
  }
  if (event?.id) {
    await svc.from("payment_webhook_events").update({
      processed: !problem, processed_at: new Date().toISOString(), error: problem,
    }).eq("id", event.id);
  }
  return NextResponse.json({ ok: true });
}

export const POST = handle;
export const PUT = handle;
