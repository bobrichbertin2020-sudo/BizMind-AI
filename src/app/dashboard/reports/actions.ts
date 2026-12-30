"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { completeJson, friendlyAiError } from "@/lib/ai/llm";
import { fillTemplate, getAiConfig } from "@/lib/ai/config";
import { runAi, TASK_TIER, tierForUser } from "@/lib/ai/router";
import { toUiLang } from "@/lib/ai/language";
import { asMonth, loadMonthlyReport, reportFacts, reportSummarySchema } from "@/lib/reports";
import type { Json } from "@/types/database";

export type ReportResult = { ok: true; message?: string } | { ok: false; error: string };

const LANG_NAME = { en: "simple English", rw: "Kinyarwanda", fr: "simple French" } as const;

const FALLBACK_PROMPT = `You are BizMind, a practical business advisor in Rwanda. Write a short monthly report about the numbers below.
Use ONLY these numbers; never invent or recalculate one. Write in {{language}}.
Return ONLY JSON: {"summary": string, "wins": [string], "watch": [string], "next_steps": [string]}

NUMBERS:
{{facts}}`;

/**
 * BizMind writes a short summary of one month. The numbers come from loadMonthlyReport
 * (worked out by the app); the AI only puts them into words. Each summary is saved as a
 * new row with the model and prompt versions used.
 */
export async function writeReportSummary(businessId: string, month: string): Promise<ReportResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!z.string().uuid().safeParse(businessId).success) return { ok: false, error: "Invalid business" };
  const m = asMonth(month);
  if (m !== month) return { ok: false, error: "Choose a month from the list" };

  const report = await loadMonthlyReport(supabase, businessId, m);
  if (!report) return { ok: false, error: "Business not found" };
  if (report.money.count === 0 && !report.stock.tracked) {
    return { ok: false, error: "There are no records for this month yet. Add sales and costs first." };
  }

  const { data: profile } = await supabase.from("profiles").select("language").eq("id", user.id).maybeSingle();
  const lang = toUiLang(profile?.language);
  const facts = reportFacts(report);

  try {
    const config = await getAiConfig(supabase, "business_monthly_report");
    const prompt = fillTemplate(config.promptContent ?? FALLBACK_PROMPT, { facts, language: LANG_NAME[lang] });
    const choice = await tierForUser(supabase, user.id, config, TASK_TIER.business_report);
    const { result, used } = await runAi({
      config, tier: choice.tier, task: "business_report",
      usage: { client: supabase, userId: user.id, limited: choice.limited },
      call: (spec) => completeJson<unknown>({
        provider: spec.provider, model: spec.modelId,
        messages: [
          { role: "system", content: prompt },
          { role: "user", content: "Write the monthly report now. Reply with the JSON object only." },
        ],
        temperature: spec.temperature, maxTokens: Math.max(spec.maxTokens ?? 0, 1500), reasoningEffort: spec.reasoningEffort,
      }),
    });
    const parsed = reportSummarySchema.safeParse(result);
    if (!parsed.success) return { ok: false, error: "BizMind's answer was not complete. Please try again." };

    const { error } = await supabase.from("business_reports").insert({
      business_id: businessId, month: `${m}-01`, content: parsed.data as unknown as Json,
      facts: { text: facts } as Json, language: lang,
      model_version_id: used.modelVersionId, prompt_version_id: config.promptVersionId, created_by: user.id,
    });
    if (error) return { ok: false, error: error.message };
  } catch (e) {
    return { ok: false, error: friendlyAiError(e) };
  }
  revalidatePath("/dashboard/reports");
  return { ok: true, message: "Summary ready" };
}

export async function deleteReportSummary(id: string, businessId: string): Promise<ReportResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again" };
  if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(businessId).success) return { ok: false, error: "Invalid record" };
  const { error, count } = await supabase.from("business_reports").delete({ count: "exact" }).eq("id", id).eq("business_id", businessId);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Summary not found" };
  revalidatePath("/dashboard/reports");
  return { ok: true, message: "Summary deleted" };
}
