// Server-only. Payment flow:
//   startPayment → network sends the prompt to the phone → the user enters their PIN
//   → refreshPayment (waiting screen, network callback, daily job, or admin "check again")
//   asks the network for the status → complete_payment() activates the plan + invoice.
// A plan is only ever activated after the network itself confirmed the payment.
import { randomUUID } from "node:crypto";
import type { ServiceClient } from "@/lib/supabase/service";
import type { Json, Payment } from "@/types/database";
import { decryptSecrets } from "./crypto";
import { GatewayError, gatewayFor, type ProviderId, type ProviderSettings } from "./gateways";
import { validatePhoneFor, type Network } from "./phone";
import { isBillingEnabled } from "@/lib/billing/switch";
import { notifyUser } from "@/lib/notify";

const kigaliDate = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Kigali" }).format(new Date(iso));

export const PROVIDER_IDS: ProviderId[] = ["MTN_MOMO", "AIRTEL_MONEY", "TEST"];
export const PROMPT_MINUTES = 10;       // after this, a waiting payment counts as expired
const MAX_ATTEMPTS_PER_10_MIN = 5;
const CHECK_THROTTLE_MS = 3000;

/** Values from .env.local / Vercel, used when Admin → Payments has none saved. */
const ENV_FALLBACK: Record<Exclude<ProviderId, "TEST">, { config: Record<string, string | undefined>; secrets: Record<string, string | undefined> }> = {
  MTN_MOMO: {
    config: { base_url: process.env.MTN_MOMO_BASE_URL, target_env: process.env.MTN_MOMO_TARGET_ENV },
    secrets: {
      subscription_key: process.env.MTN_MOMO_SUBSCRIPTION_KEY,
      api_user: process.env.MTN_MOMO_API_USER,
      api_key: process.env.MTN_MOMO_API_KEY,
    },
  },
  AIRTEL_MONEY: {
    config: { base_url: process.env.AIRTEL_MONEY_BASE_URL },
    secrets: { client_id: process.env.AIRTEL_MONEY_CLIENT_ID, client_secret: process.env.AIRTEL_MONEY_CLIENT_SECRET },
  },
};

const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, String(v).trim()]));

export type ProviderRow = {
  provider: ProviderId; display_name: string; enabled: boolean; environment: "sandbox" | "live";
  receiving_number: string | null; receiving_name: string | null; config: Json;
  secrets_encrypted: string | null; secrets_hint: Json; secrets_updated_at: string | null; updated_at: string;
};

export async function loadProvider(svc: ServiceClient, provider: ProviderId): Promise<{ row: ProviderRow; settings: ProviderSettings }> {
  const { data, error } = await svc.from("payment_providers").select("*").eq("provider", provider).single();
  if (error || !data) throw new Error(`Payment provider ${provider} not found`);
  const row = data as unknown as ProviderRow;
  const saved = decryptSecrets(row.secrets_encrypted);
  const fb = provider === "TEST" ? { config: {}, secrets: {} } : ENV_FALLBACK[provider];
  return {
    row,
    settings: {
      provider,
      environment: row.environment,
      config: { ...clean(fb.config), ...clean((row.config ?? {}) as Record<string, unknown>) },
      secrets: { ...clean(fb.secrets), ...clean(saved) },
    },
  };
}

export function appBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");
}

export function callbackUrl(provider: ProviderId): string {
  return `${appBaseUrl()}/api/payments/callback/${provider === "MTN_MOMO" ? "mtn" : provider === "AIRTEL_MONEY" ? "airtel" : "test"}`;
}

export type StartResult =
  | { ok: true; paymentId: string; resumed?: boolean }
  | { ok: false; error: string };

export async function startPayment(svc: ServiceClient, input: {
  userId: string; isStaff: boolean; planId: string; provider: ProviderId; phone: string;
}): Promise<StartResult> {
  // Free mode (Admin → Billing): nobody can pay, nothing to pay for
  if (!(await isBillingEnabled(svc))) return { ok: false, error: "BizMind AI is free to use right now: there's nothing to pay." };
  const { data: plan } = await svc.from("subscription_plans").select("id, name, slug, price_rwf, is_active").eq("id", input.planId).maybeSingle();
  if (!plan || !plan.is_active) return { ok: false, error: "That plan isn't available" };
  const price = Number(plan.price_rwf);
  if (!(price > 0)) return { ok: false, error: "The Free plan doesn't need a payment" };

  let row: ProviderRow, settings: ProviderSettings;
  try {
    ({ row, settings } = await loadProvider(svc, input.provider));
  } catch (e) {
    console.error("[payments] load provider", (e as Error).message);
    return { ok: false, error: "This payment method isn't available right now" };
  }
  if (!row.enabled || (input.provider === "TEST" && !input.isStaff)) {
    return { ok: false, error: "This payment method isn't available right now" };
  }

  let msisdn = input.phone.replace(/[^\d]/g, "");
  if (input.provider !== "TEST") {
    const v = validatePhoneFor(input.provider as Network, input.phone);
    if (!v.ok) return { ok: false, error: v.error };
    msisdn = v.msisdn;
  } else if (!msisdn) {
    msisdn = "250780000000";
  }

  // A payment already waiting: carry on with it instead of sending a second prompt
  const now = Date.now();
  const { data: waiting } = await svc.from("payments").select("id, expires_at")
    .eq("user_id", input.userId).eq("status", "PENDING").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (waiting?.expires_at && new Date(waiting.expires_at).getTime() > now) {
    return { ok: true, paymentId: waiting.id, resumed: true };
  }

  const { count } = await svc.from("payments").select("id", { count: "exact", head: true })
    .eq("user_id", input.userId).gte("created_at", new Date(now - 10 * 60_000).toISOString());
  if ((count ?? 0) >= MAX_ATTEMPTS_PER_10_MIN) {
    return { ok: false, error: "Too many payment attempts. Please wait 10 minutes and try again." };
  }

  const paymentId = randomUUID();
  const currency = settings.config.currency || "RWF";
  const { error: insErr } = await svc.from("payments").insert({
    id: paymentId,
    user_id: input.userId,
    plan_id: plan.id,
    amount: price,
    currency,
    status: "PENDING",
    provider: input.provider,
    phone_number: msisdn,
    idempotency_key: paymentId,
    environment: row.environment,
    expires_at: new Date(now + PROMPT_MINUTES * 60_000).toISOString(),
    metadata: { plan_slug: plan.slug, plan_name: plan.name } as Json,
  });
  if (insErr) {
    console.error("[payments] insert", insErr.message);
    return { ok: false, error: "Couldn't start the payment. Please try again." };
  }

  try {
    const { providerReference } = await gatewayFor(settings).requestPayment({
      paymentId, amount: price, currency, msisdn,
      description: `BizMind AI ${plan.name} plan`,
      callbackUrl: callbackUrl(input.provider),
    });
    await svc.from("payments").update({ provider_reference: providerReference }).eq("id", paymentId);
    return { ok: true, paymentId };
  } catch (e) {
    const userMessage = e instanceof GatewayError ? e.userMessage : "Couldn't reach the mobile money network. Please try again.";
    console.error("[payments] request", (e as Error).message);
    await svc.from("payments").update({ status: "FAILED", failure_reason: userMessage }).eq("id", paymentId);
    return { ok: false, error: userMessage };
  }
}

/**
 * Asks the network for the payment's status and records the result.
 * `force` skips the throttle and also re-checks payments that timed out in the last day
 * (someone may approve the prompt late): used by callbacks, the daily job and admins.
 */
export async function refreshPayment(svc: ServiceClient, paymentId: string, opts: { force?: boolean } = {}): Promise<Payment | null> {
  const { data } = await svc.from("payments").select("*").eq("id", paymentId).maybeSingle();
  const payment = data as Payment | null;
  if (!payment) return null;

  const meta = (payment.metadata ?? {}) as Record<string, unknown>;
  const lateCheck = opts.force && payment.status === "FAILED" && meta.timed_out === true
    && Date.now() - new Date(payment.created_at).getTime() < 24 * 3600_000;
  if (payment.status !== "PENDING" && !lateCheck) return payment;
  if (!opts.force && payment.checked_at && Date.now() - new Date(payment.checked_at).getTime() < CHECK_THROTTLE_MS) return payment;
  if (!payment.provider_reference) {
    return expireIfDue(svc, payment);
  }

  let status;
  try {
    const { settings } = await loadProvider(svc, payment.provider as ProviderId);
    status = await gatewayFor(settings).checkStatus(payment.provider_reference, payment);
  } catch (e) {
    console.error("[payments] status", (e as Error).message);
    await svc.from("payments").update({ checked_at: new Date().toISOString() }).eq("id", payment.id);
    return expireIfDue(svc, payment);
  }

  if (status.status === "SUCCESSFUL") {
    // MTN reports the amount; Airtel and test payments confirm our own transaction (with our amount)
    const reported = status.amount ?? Number(payment.amount);
    const { data: done, error } = await svc.rpc("complete_payment", {
      p_payment_id: payment.id,
      p_reported_amount: reported,
      p_financial_id: status.financialId ?? undefined,
    });
    const result = (done ?? {}) as { already?: boolean; plan_name?: string; period_end?: string };
    if (!error && !result.already) {
      await notifyUser({
        userId: payment.user_id, type: "payment_success", link: "/dashboard/subscription",
        data: { plan: result.plan_name ?? "", until: result.period_end ? kigaliDate(result.period_end) : "" },
        dedupeKey: `payment_success:${payment.id}`,
      });
    }
    if (error) {
      console.error("[payments] complete", error.message);
      await svc.from("payments").update({
        status: "FAILED", failure_reason: "Payment received but couldn't be applied. Support will fix this.",
        metadata: { ...meta, complete_error: error.message } as Json, checked_at: new Date().toISOString(),
      }).eq("id", payment.id);
    }
  } else if (status.status === "FAILED") {
    await notifyUser({
      userId: payment.user_id, type: "payment_failed", link: "/dashboard/subscription",
      data: { reason: status.reason }, dedupeKey: `payment_failed:${payment.id}`,
    });
    await svc.from("payments").update({
      status: "FAILED", failure_reason: status.reason, checked_at: new Date().toISOString(),
      metadata: { ...meta, timed_out: false } as Json,
    }).eq("id", payment.id);
  } else {
    await svc.from("payments").update({ checked_at: new Date().toISOString() }).eq("id", payment.id);
    if (payment.status === "PENDING") return expireIfDue(svc, payment);
  }
  const { data: after } = await svc.from("payments").select("*").eq("id", payment.id).single();
  return after as Payment;
}

async function expireIfDue(svc: ServiceClient, payment: Payment): Promise<Payment> {
  if (payment.status !== "PENDING" || !payment.expires_at || new Date(payment.expires_at).getTime() > Date.now()) return payment;
  const meta = (payment.metadata ?? {}) as Record<string, unknown>;
  const { data } = await svc.from("payments").update({
    status: "FAILED",
    failure_reason: "The payment prompt expired before it was confirmed.",
    metadata: { ...meta, timed_out: true } as Json,
  }).eq("id", payment.id).eq("status", "PENDING").select("*").maybeSingle();
  return (data as Payment | null) ?? payment;
}

/** What the waiting screen needs (no internal details). */
export async function paymentView(svc: ServiceClient, payment: Payment) {
  const meta = (payment.metadata ?? {}) as Record<string, unknown>;
  let periodEnd: string | null = (meta.period_end as string | undefined) ?? null;
  let invoiceNumber: string | null = null;
  if (payment.status === "COMPLETED") {
    const { data: inv } = await svc.from("invoices").select("invoice_number").eq("payment_id", payment.id).maybeSingle();
    invoiceNumber = inv?.invoice_number ?? null;
    if (!periodEnd && payment.subscription_id) {
      const { data: sub } = await svc.from("subscriptions").select("expires_at").eq("id", payment.subscription_id).maybeSingle();
      periodEnd = sub?.expires_at ?? null;
    }
  }
  return {
    id: payment.id,
    status: payment.status,
    provider: payment.provider,
    amount: Number(payment.amount),
    currency: payment.currency,
    planName: (meta.plan_name as string | undefined) ?? null,
    failureReason: payment.failure_reason,
    expiresAt: payment.expires_at,
    periodEnd,
    invoiceNumber,
  };
}
export type PaymentView = Awaited<ReturnType<typeof paymentView>>;
