import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyAiError } from "@/lib/ai/llm";
import { generateSection } from "@/lib/idea-workspace";
import { SECTION_ORDER } from "@/lib/idea-sections";
import { notifyUser } from "@/lib/notify";
import type { BusinessIdea, IdeaSectionType } from "@/types/database";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({ instruction: z.string().max(500).nullish() }).nullish();

/** Generate (or regenerate) one section of one idea. Each call saves a new version. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; type: string }> }) {
  const { id, type: rawType } = await params;
  const type = rawType as IdeaSectionType;
  if (!z.string().uuid().safeParse(id).success || !SECTION_ORDER.includes(type)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });

  const { data: profile } = await supabase.from("profiles").select("is_suspended").eq("id", user.id).single();
  if (!profile || profile.is_suspended) return NextResponse.json({ error: "Account unavailable" }, { status: 403 });

  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Instructions are too long (max 500 characters)" }, { status: 400 });

  // RLS: only the owner's idea and sections are visible
  const [{ data: idea }, { data: section }] = await Promise.all([
    supabase.from("business_ideas").select("*").eq("id", id).eq("user_id", user.id).maybeSingle(),
    supabase.from("idea_sections").select("id, status, updated_at").eq("idea_id", id).eq("section_type", type).eq("user_id", user.id).maybeSingle(),
  ]);
  if (!idea || !section) return NextResponse.json({ error: "Idea not found" }, { status: 404 });

  // Don't start a second run while one is in progress (stale after 2 minutes)
  if (section.status === "generating" && Date.now() - Date.parse(section.updated_at) < 120_000) {
    return NextResponse.json({ error: "BizMind is already working on this section" }, { status: 409 });
  }

  try {
    const v = await generateSection(supabase, idea as BusinessIdea, section.id, type, body.data?.instruction);

    // Notifications: a redone section, or the first time every section is ready
    const link = `/dashboard/ideas/${id}`;
    if (v.version_no > 1) {
      await notifyUser({ userId: user.id, type: "idea_updated", data: { idea_id: id, title: idea.title, section: type }, link });
    } else {
      const { data: all } = await supabase.from("idea_sections").select("status").eq("idea_id", id);
      if (all && all.length >= SECTION_ORDER.length && all.every((s) => s.status === "ready")) {
        await notifyUser({ userId: user.id, type: "idea_ready", data: { idea_id: id, title: idea.title }, link, dedupeKey: `idea_ready:${id}` });
      }
    }
    return NextResponse.json({ ok: true, versionNo: v.version_no });
  } catch (e) {
    console.error(`[ideas/sections/${type}]`, e);
    return NextResponse.json({ error: friendlyAiError(e) }, { status: 502 });
  }
}
