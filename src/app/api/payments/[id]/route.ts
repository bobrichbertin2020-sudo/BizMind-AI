import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import { payingUser } from "@/lib/payments/auth";
import { paymentView, refreshPayment } from "@/lib/payments/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The waiting screen polls this: checks with the network, returns the current status. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const who = await payingUser();
  if (!who) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });

  // RLS: only the user's own payment is visible here
  const { data: own } = await who.supabase.from("payments").select("id").eq("id", id).maybeSingle();
  if (!own) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const svc = createServiceClient();
  const payment = await refreshPayment(svc, id);
  if (!payment) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(await paymentView(svc, payment), { headers: { "Cache-Control": "no-store" } });
}
