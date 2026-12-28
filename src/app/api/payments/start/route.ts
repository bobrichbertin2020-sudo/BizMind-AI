import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import { payingUser } from "@/lib/payments/auth";
import { PROVIDER_IDS, startPayment } from "@/lib/payments/service";
import type { ProviderId } from "@/lib/payments/gateways";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  planId: z.string().uuid(),
  provider: z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]]),
  phone: z.string().trim().max(30),
});

/** Starts a subscription payment: the network sends a prompt to the user's phone. */
export async function POST(request: Request) {
  const who = await payingUser();
  if (!who) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the payment details" }, { status: 400 });

  const result = await startPayment(createServiceClient(), {
    userId: who.user.id, isStaff: who.isStaff, ...parsed.data,
  });
  return result.ok
    ? NextResponse.json({ paymentId: result.paymentId, resumed: result.resumed ?? false })
    : NextResponse.json({ error: result.error }, { status: 400 });
}
