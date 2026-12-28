// Server-side only. The AI learning loop:
//   👎 feedback → draft a better prompt → test old vs new on the same questions
//   → save an Update proposal for an admin to approve (nothing goes live here).
// Runs weekly (Vercel cron → /api/cron/ai-review) or from Admin → AI → "Run review now".

import type { ServiceClient } from "@/lib/supabase/service";
import { completeJson, completeText } from "@/lib/ai/llm";
import { fillTemplate, getAiConfigAsService, type AiConfig } from "@/lib/ai/config";
import { runAi } from "@/lib/ai/router";
import type { Json } from "@/types/database";

/** Fixed questions every candidate prompt is tested on (plus real badly-rated questions). */
export const TEST_QUESTIONS = [
  "I have 300,000 RWF and live in Musanze. What small business can I start?",
  "How do I register a small shop with RDB and do I need to pay VAT?",
  "My boutique in Kigali sells 50,000 RWF a day but I never have cash at the end of the month. What should I check?",
];

const MAX_REAL_QUESTIONS = 2;
const DEFAULT_MIN_NEGATIVE = 3;

export type ReviewResult =
  | { status: "created"; proposalId: string; negatives: number; currentScore: number; proposedScore: number }
  | { status: "skipped"; reason: string };

type BadAnswer = { feedbackId: string; question: string; answer: string; comment: string | null };

const placeholders = (text: string) => [...new Set([...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))];

async function collectBadAnswers(service: ServiceClient, promptVersionId: string, since: string | null): Promise<BadAnswer[]> {
  let q = service.from("ai_feedback").select("id, message_id, comment, created_at")
    .eq("prompt_version_id", promptVersionId).lte("rating", 2).not("message_id", "is", null)
    .order("created_at", { ascending: false }).limit(30);
  if (since) q = q.gt("created_at", since);
  const { data: feedback } = await q;
  const rows = feedback ?? [];
  if (!rows.length) return [];

  const { data: msgs } = await service.from("ai_messages")
    .select("id, conversation_id, content, created_at").in("id", rows.map((f) => f.message_id!));
  const out: BadAnswer[] = [];
  for (const f of rows) {
    const m = (msgs ?? []).find((x) => x.id === f.message_id);
    if (!m) continue;
    // The user's question is the last user message before the answer
    const { data: prev } = await service.from("ai_messages").select("content")
      .eq("conversation_id", m.conversation_id).eq("role", "user").lt("created_at", m.created_at)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    out.push({ feedbackId: f.id, question: prev?.content ?? "(unknown question)", answer: m.content, comment: f.comment });
  }
  return out;
}

function advisorSystem(template: string) {
  return fillTemplate(template, {
    user_name: "a test user",
    context: "What you know about this user:\n\nNothing yet (this is an automated quality test).",
  });
}

async function answerWith(cfg: AiConfig, template: string, question: string) {
  const { result } = await runAi({
    config: cfg, tier: "standard", task: "prompt_test_answer",
    call: (spec) => completeText({
      provider: spec.provider, model: spec.modelId, temperature: spec.temperature, reasoningEffort: spec.reasoningEffort,
      maxTokens: 1200,
      messages: [{ role: "system", content: advisorSystem(template) }, { role: "user", content: question }],
    }),
  });
  return result;
}

/**
 * Runs one review for a prompt type (default: the chat advisor).
 * `force` lowers the threshold to 1 bad rating (admin "Run review now").
 */
export async function runAiReview(
  service: ServiceClient,
  opts: { promptType?: string; force?: boolean; origin?: "auto" | "manual" } = {},
): Promise<ReviewResult> {
  const promptType = opts.promptType ?? "advisor_system";
  const minNegative = opts.force ? 1 : Number(process.env.AI_REVIEW_MIN_NEGATIVE) || DEFAULT_MIN_NEGATIVE;

  const { data: pendingRow } = await service.from("ai_update_proposals").select("id")
    .eq("prompt_type", promptType).eq("status", "PENDING").limit(1).maybeSingle();
  if (pendingRow) return { status: "skipped", reason: "A proposal is already waiting for admin review" };

  const advisor = await getAiConfigAsService(service, promptType);
  if (!advisor.promptVersionId || !advisor.promptContent) return { status: "skipped", reason: `No active "${promptType}" prompt` };

  const { data: current } = await service.from("ai_prompt_versions")
    .select("id, name, content, variables").eq("id", advisor.promptVersionId).single();
  if (!current) return { status: "skipped", reason: "Active prompt not found" };

  // Only feedback newer than the last proposal for this prompt counts
  const { data: last } = await service.from("ai_update_proposals").select("created_at")
    .eq("prompt_type", promptType).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const bad = await collectBadAnswers(service, current.id, last?.created_at ?? null);
  const { count: positives } = await service.from("ai_feedback").select("id", { count: "exact", head: true })
    .eq("prompt_version_id", current.id).gte("rating", 4);

  if (bad.length < minNegative) {
    return { status: "skipped", reason: `Not enough bad ratings yet (${bad.length} of ${minNegative} needed)` };
  }

  // ---- 2. draft an improved prompt ----
  const reviewer = await getAiConfigAsService(service, "ai_prompt_reviewer");
  const feedbackText = bad.slice(0, 15).map((b, i) =>
    `#${i + 1} QUESTION: ${b.question.slice(0, 600)}\nANSWER: ${b.answer.slice(0, 1500)}\nUSER COMMENT: ${b.comment ?? "(none)"}`
  ).join("\n\n");
  type Draft = { title?: string; summary?: string; improvements?: unknown; risks?: unknown; new_prompt?: string };
  const { result: draft } = await runAi({
    config: reviewer, tier: "advanced", task: "prompt_review", usage: { client: service, userId: null },
    call: (spec) => completeJson<Draft>({
      provider: spec.provider, model: spec.modelId, reasoningEffort: spec.reasoningEffort, maxTokens: Math.max(spec.maxTokens ?? 0, 4000),
      messages: [
        { role: "system", content: fillTemplate(reviewer.promptContent ?? "", { current_prompt: current.content, feedback: feedbackText }) },
        { role: "user", content: "Write the improved prompt now. Reply with the JSON object only." },
      ],
    }),
  });
  const newPrompt = (draft.new_prompt ?? "").trim();
  if (newPrompt.length < 200) return { status: "skipped", reason: "The reviewer did not return a usable prompt" };
  const missing = placeholders(current.content).filter((p) => !placeholders(newPrompt).includes(p));
  if (missing.length) return { status: "skipped", reason: `Draft dropped required placeholders: ${missing.join(", ")}` };

  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).map((s) => s.slice(0, 300)).slice(0, 10) : []);
  const title = (draft.title ?? "Advisor prompt update").toString().slice(0, 120);
  const stamp = new Date().toISOString().slice(0, 10);

  const { data: proposed, error: pErr } = await service.from("ai_prompt_versions").insert({
    name: `${current.name} → proposed ${stamp}`,
    prompt_type: promptType,
    content: newPrompt,
    variables: current.variables,
    is_active: false,
  }).select("id, name").single();
  if (pErr || !proposed) throw new Error(pErr?.message ?? "Couldn't save the proposed prompt");

  try {
    // ---- 3. test current vs proposed on the same questions ----
    const questions = [...TEST_QUESTIONS, ...bad.slice(0, MAX_REAL_QUESTIONS).map((b) => b.question.slice(0, 600))];
    const items: { question: string; current: string; proposed: string; swap: boolean }[] = [];
    for (const q of questions) {
      const cur = await answerWith(advisor, current.content, q);
      const prop = await answerWith(advisor, newPrompt, q);
      items.push({ question: q, current: cur, proposed: prop, swap: Math.random() < 0.5 }); // random A/B order
    }

    const judge = await getAiConfigAsService(service, "ai_answer_judge");
    const pairs = items.map((it, i) => {
      const [a, b] = it.swap ? [it.proposed, it.current] : [it.current, it.proposed];
      return `QUESTION ${i + 1}: ${it.question}\n\nANSWER A:\n${a.slice(0, 2500)}\n\nANSWER B:\n${b.slice(0, 2500)}`;
    }).join("\n\n-----\n\n");
    const { result: verdict } = await runAi({
      config: judge, tier: "standard", task: "answer_judge", usage: { client: service, userId: null },
      call: (spec) => completeJson<{ scores?: { a?: number; b?: number; reason?: string }[] }>({
        provider: spec.provider, model: spec.modelId, reasoningEffort: spec.reasoningEffort, maxTokens: 2000,
        messages: [
          { role: "system", content: fillTemplate(judge.promptContent ?? "", { pairs }) },
          { role: "user", content: "Score every question now. Reply with the JSON object only." },
        ],
      }),
    });

    const clamp = (n: unknown) => Math.max(1, Math.min(10, Number(n) || 5));
    const scored = items.map((it, i) => {
      const s = verdict.scores?.[i] ?? {};
      const [aScore, bScore] = [clamp(s.a), clamp(s.b)];
      return {
        question: it.question,
        current_answer: it.current,
        proposed_answer: it.proposed,
        current_score: it.swap ? bScore : aScore,
        proposed_score: it.swap ? aScore : bScore,
        reason: (s.reason ?? "").toString().slice(0, 500),
      };
    });
    const avg = (k: "current_score" | "proposed_score") =>
      Math.round((scored.reduce((sum, x) => sum + x[k], 0) / scored.length) * 10) / 10;
    const currentScore = avg("current_score");
    const proposedScore = avg("proposed_score");

    const { data: run, error: rErr } = await service.from("ai_evaluation_runs").insert({
      model_version_id: advisor.modelVersionId,
      prompt_version_id: proposed.id,
      eval_type: "prompt_ab",
      config: { baseline_prompt_version_id: current.id, questions } as unknown as Json,
      results: { items: scored, current_avg: currentScore, proposed_avg: proposedScore } as unknown as Json,
      score: Math.round((proposedScore / 10) * 10000) / 10000,
      passed: proposedScore >= currentScore,
      notes: `Current ${currentScore}/10 vs proposed ${proposedScore}/10 on ${scored.length} questions`,
    }).select("id").single();
    if (rErr || !run) throw new Error(rErr?.message ?? "Couldn't save the test results");

    // ---- 4. the proposal the admin reviews ----
    const { data: proposal, error: prErr } = await service.from("ai_update_proposals").insert({
      proposal_type: "prompt",
      prompt_type: promptType,
      title,
      summary: (draft.summary ?? "").toString().slice(0, 1000),
      origin: opts.origin ?? "auto",
      current_version: { prompt_version_id: current.id, name: current.name, bad_ratings: bad.length, good_ratings: positives ?? 0 } as Json,
      proposed_version: { prompt_version_id: proposed.id, name: proposed.name } as Json,
      improvements: list(draft.improvements),
      risks: list(draft.risks),
      eval_run_id: run.id,
      feedback_ids: bad.map((b) => b.feedbackId),
      status: "PENDING",
    }).select("id").single();
    if (prErr || !proposal) throw new Error(prErr?.message ?? "Couldn't save the proposal");

    return { status: "created", proposalId: proposal.id, negatives: bad.length, currentScore, proposedScore };
  } catch (e) {
    await service.from("ai_prompt_versions").delete().eq("id", proposed.id); // don't leave an orphan draft
    throw e;
  }
}
