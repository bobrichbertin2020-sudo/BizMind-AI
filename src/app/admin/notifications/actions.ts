"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaffAction, logAdminAction, type ActionResult } from "@/lib/admin/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { ALL_ROLES } from "@/lib/admin/permissions";
import type { AdminUserRow, Json } from "@/types/database";

const text = (max: number) => z.string().trim().max(max).optional().default("");
const schema = z.object({
  audience: z.enum(["all", "role", "user"]),
  role: z.string().optional(),
  email: z.string().trim().optional(),
  link: z.string().trim().max(300).optional().default("")
    .refine((v) => !v || v.startsWith("/") || /^https:\/\//.test(v), "The link must start with / (a page in BizMind) or https://"),
  title_en: text(120), title_rw: text(120), title_fr: text(120),
  body_en: text(1000), body_rw: text(1000), body_fr: text(1000),
  send_email: z.literal("on").optional(),
});

/** Admin → Notifications: send a message to everyone, one role, or one user (platform admins only). */
export async function sendBroadcast(fd: FormData): Promise<ActionResult> {
  const { ctx, error } = await requireStaffAction("notifications.send");
  if (error) return error;

  const parsed = schema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the message" };
  const v = parsed.data;

  // At least one language with both a title and a text
  const langs = (["en", "rw", "fr"] as const).filter((l) => v[`title_${l}`] && v[`body_${l}`]);
  if (!langs.length) return { ok: false, error: "Write a title and a message in at least one language" };
  const title = Object.fromEntries(langs.map((l) => [l, v[`title_${l}`]]));
  const body = Object.fromEntries(langs.map((l) => [l, v[`body_${l}`]]));

  let audienceValue: string | null = null;
  if (v.audience === "role") {
    if (!v.role || !(ALL_ROLES as string[]).includes(v.role)) return { ok: false, error: "Choose a role" };
    audienceValue = v.role;
  } else if (v.audience === "user") {
    if (!v.email) return { ok: false, error: "Enter the user's email" };
    const { data } = await ctx.supabase.rpc("admin_list_users", { p_search: v.email, p_role: null, p_limit: 5, p_offset: 0 });
    const match = ((data ?? []) as AdminUserRow[]).find((u) => u.email?.toLowerCase() === v.email!.toLowerCase());
    if (!match) return { ok: false, error: `No user with the email ${v.email}` };
    audienceValue = match.id;
  }

  const svc = createServiceClient();
  const { data: row, error: insErr } = await svc.from("notification_broadcasts").insert({
    created_by: ctx.user.id, audience: v.audience, audience_value: audienceValue,
    title: title as Json, body: body as Json, link: v.link || null, send_email: v.send_email === "on",
  }).select("id").single();
  if (insErr || !row) return { ok: false, error: insErr?.message ?? "Couldn't save the message" };

  const { data: sent, error: sendErr } = await svc.rpc("send_broadcast", { p_broadcast: row.id });
  if (sendErr) return { ok: false, error: sendErr.message };

  await logAdminAction(ctx, "notification.broadcast", "notification_broadcast", row.id, {
    audience: v.audience, audience_value: v.audience === "user" ? v.email : audienceValue, languages: langs, recipients: sent ?? 0, email: v.send_email === "on",
  });
  revalidatePath("/admin/notifications");
  const who = `${sent ?? 0} ${sent === 1 ? "person" : "people"}`;
  return { ok: true, message: v.send_email === "on" ? `Sent to ${who}. Emails go out within a few minutes.` : `Sent to ${who}` };
}
