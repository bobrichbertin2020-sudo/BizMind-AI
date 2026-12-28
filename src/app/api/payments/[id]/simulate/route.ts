import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import { payingUser } from "@/lib/payments/auth";
import { paymentView, refreshPayment } from "@/lib/payments/service";
import type { Json } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ outcome: z.enum(["approve", "decline"]) });

/** Test payments only (staff): plays the part of the phone, approving or declining. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!z.string().uuid().safeParse(id).success || !parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const who = await payingUser();
  if (!who?.isStaff) return NextResponse.json({ error: "Test payments are for staff accounts only" }, { status: 403 });

  const { data: own } = await who.supabase.from("payments").select("id, provider, status, metadata").eq("id", id).maybeSingle();
  if (!own || own.provider !== "TEST") return NextResponse.json({ error: "Not a test payment" }, { status: 400 });
  if (own.status !== "PENDING") return NextResponse.json({ error: "This payment is already finished" }, { status: 400 });

  const svc = createServiceClient();
  await svc.from("payments").update({
    metadata: { ...((own.metadata ?? {}) as Record<string, unknown>), test_outcome: parsed.data.outcome } as Json,
  }).eq("id", id);
  const payment = await refreshPayment(svc, id, { force: true });
  return NextResponse.json(payment ? await paymentView(svc, payment) : { error: "Not found" });
}
