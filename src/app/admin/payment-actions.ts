"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaffAction, logAdminAction, type ActionResult } from "@/lib/admin/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { decryptSecrets, encryptSecrets, hintFor, secretsKeyConfigured } from "@/lib/payments/crypto";
import { gatewayFor } from "@/lib/payments/gateways";
import { loadProvider, refreshPayment } from "@/lib/payments/service";
import { PROVIDER_FIELDS, PROVIDER_DEFAULTS, type ConfigurableProvider } from "@/lib/payments/fields";
import type { Database, Json } from "@/types/database";

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};
const providerSchema = z.enum(["MTN_MOMO", "AIRTEL_MONEY", "TEST"]);
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Saves a network's settings. Blank key fields keep the saved key; "clear" removes them all. */
export async function savePaymentProvider(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("billing.manage");
  if (error) return error;
  try {
    const provider = providerSchema.parse(str(fd, "provider"));
    const environment = z.enum(["sandbox", "live"]).parse(str(fd, "environment") || "sandbox");
    const enabled = fd.get("enabled") === "on";
    const svc = createServiceClient();
    const { data: current } = await svc.from("payment_providers").select("secrets_encrypted, secrets_hint").eq("provider", provider).single();

    const update: Database["public"]["Tables"]["payment_providers"]["Update"] = {
      enabled,
      environment,
      receiving_number: str(fd, "receiving_number") || null,
      receiving_name: str(fd, "receiving_name") || null,
      updated_by: ctx.user.id,
    };
    const changedKeys: string[] = [];

    if (provider !== "TEST") {
      const p = provider as ConfigurableProvider;
      const defaults = PROVIDER_DEFAULTS[p][environment];
      const config: Record<string, string> = {};
      const other = PROVIDER_DEFAULTS[p][environment === "live" ? "sandbox" : "live"];
      for (const f of PROVIDER_FIELDS[p].config) {
        const typed = str(fd, f.key);
        // Switching Sandbox ↔ Live: values that were the other mode's defaults follow the switch
        config[f.key] = !typed || typed === other[f.key] ? defaults[f.key] || "" : typed;
      }
      update.config = config as Json;

      const clear = fd.get("clear_secrets") === "on";
      const typed: Record<string, string> = Object.fromEntries(PROVIDER_FIELDS[p].secrets.map((f) => [f.key, str(fd, f.key)]).filter(([, v]) => v));
      if (clear || Object.keys(typed).length) {
        if (!secretsKeyConfigured()) {
          return { ok: false, error: "PAYMENT_SECRETS_KEY isn't set on the server, so keys can't be saved securely. Add it in Vercel → Settings → Environment Variables, redeploy, then try again." };
        }
        let saved: Record<string, string> = {};
        if (!clear) {
          try { saved = decryptSecrets(current?.secrets_encrypted); } catch { saved = {}; } // unreadable: replace
        }
        const merged = { ...saved, ...typed };
        update.secrets_encrypted = Object.keys(merged).length ? encryptSecrets(merged) : null;
        update.secrets_hint = Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, hintFor(v)])) as Json;
        update.secrets_updated_at = new Date().toISOString();
        changedKeys.push(...(clear ? ["(all cleared)"] : Object.keys(typed)));
      }
      if (enabled && environment === "live") {
        const have = clear ? {} : { ...((current?.secrets_hint ?? {}) as Record<string, string>), ...typed };
        const missing = PROVIDER_FIELDS[p].secrets.filter((f) => !have[f.key] && !process.env[f.env]);
        if (missing.length) {
          return { ok: false, error: `Add ${missing.map((f) => f.label).join(", ")} before turning on live payments.` };
        }
      }
    }

    const { error: dbError } = await svc.from("payment_providers").update(update).eq("provider", provider);
    if (dbError) return { ok: false, error: dbError.message };

    // Never log key values: only which ones changed
    await logAdminAction(ctx, "payment_provider.update", "payment_provider", null, {
      provider, enabled, environment, receiving_number: update.receiving_number ?? null,
      keys_changed: changedKeys.length ? changedKeys : undefined,
    });
    revalidatePath("/admin/billing");
    return { ok: true, message: `${provider === "MTN_MOMO" ? "MTN MoMo" : provider === "AIRTEL_MONEY" ? "Airtel Money" : "Test payments"} saved` };
  } catch (e) {
    return { ok: false, error: errorText(e) };
  }
}

export async function testPaymentProvider(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("billing.manage");
  if (error) return error;
  try {
    const provider = providerSchema.parse(str(fd, "provider"));
    const { settings } = await loadProvider(createServiceClient(), provider);
    const message = await gatewayFor(settings).testConnection();
    await logAdminAction(ctx, "payment_provider.test", "payment_provider", null, { provider, ok: true });
    return { ok: true, message };
  } catch (e) {
    return { ok: false, error: `Connection failed: ${errorText(e)}` };
  }
}

/** Asks the network again about one payment (pending, or timed out in the last day). */
export async function recheckPayment(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("billing.manage");
  if (error) return error;
  try {
    const id = z.string().uuid().parse(str(fd, "payment_id"));
    const payment = await refreshPayment(createServiceClient(), id, { force: true });
    if (!payment) return { ok: false, error: "Payment not found" };
    await logAdminAction(ctx, "payment.recheck", "payment", id, { status: payment.status });
    revalidatePath("/admin/billing");
    return { ok: true, message: `Status: ${payment.status}${payment.failure_reason ? ` (${payment.failure_reason})` : ""}` };
  } catch (e) {
    return { ok: false, error: errorText(e) };
  }
}

/** For money confirmed outside the system (e.g. checked in the MoMo merchant portal). Activates the plan. */
export async function markPaymentPaid(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("billing.manage");
  if (error) return error;
  try {
    const id = z.string().uuid().parse(str(fd, "payment_id"));
    const reason = str(fd, "reason");
    if (reason.length < 5) return { ok: false, error: "Write how you confirmed the payment (e.g. the MoMo transaction ID)" };
    const { data, error: rpcError } = await createServiceClient().rpc("complete_payment", {
      p_payment_id: id, p_reported_amount: 0, p_manual_by: ctx.user.id, p_note: reason.slice(0, 500),
    });
    if (rpcError) return { ok: false, error: rpcError.message };
    await logAdminAction(ctx, "payment.mark_paid", "payment", id, { reason, result: data as Json });
    revalidatePath("/admin/billing");
    return { ok: true, message: "Marked as paid: the plan is active and the invoice was created" };
  } catch (e) {
    return { ok: false, error: errorText(e) };
  }
}

/**
 * Payments on/off (platform admin). Off = free mode: no prices, plans or payments anywhere
 * for users and every limit lifted (migration 029). On = the full subscription system.
 */
export async function setBillingEnabled(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("billing.manage");
  if (error) return error;
  const on = str(fd, "enabled") === "true";
  // Through the admin's own session, so the platform_settings RLS policy applies too
  const { error: dbError } = await ctx.supabase.from("platform_settings")
    .upsert({ key: "billing_enabled", value: on as Json, updated_by: ctx.user.id }, { onConflict: "key" });
  if (dbError) return { ok: false, error: dbError.message };
  await logAdminAction(ctx, on ? "billing.enable" : "billing.disable", "platform_settings", null, { billing_enabled: on });
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: on
      ? "Payments are ON: users now see plans, limits and the Subscribe buttons."
      : "Payments are OFF: BizMind AI is free for everyone.",
  };
}
