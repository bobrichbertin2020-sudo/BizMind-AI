"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Megaphone, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/admin/action-form";
import { sendBroadcast } from "@/app/admin/notifications/actions";
import { cn } from "@/lib/utils";

const LANGS = [
  { code: "en", label: "English" },
  { code: "rw", label: "Kinyarwanda" },
  { code: "fr", label: "Français" },
] as const;

/** Compose a message: who gets it, text in 1–3 languages, optional link, preview, confirm. */
export function BroadcastForm({ total, roleCounts, roles }: {
  total: number;
  roleCounts: Record<string, number>;
  roles: { value: string; label: string }[];
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  const [audience, setAudience] = useState<"all" | "role" | "user">("all");
  const [role, setRole] = useState(roles[0]?.value ?? "");
  const [lang, setLang] = useState<(typeof LANGS)[number]["code"]>("en");
  const [text, setText] = useState<Record<string, string>>({});
  const [byEmail, setByEmail] = useState(false);

  const set = (k: string, v: string) => setText((t) => ({ ...t, [k]: v }));
  const filled = LANGS.filter((l) => text[`title_${l.code}`]?.trim() && text[`body_${l.code}`]?.trim());
  const count = audience === "all" ? total : audience === "role" ? roleCounts[role] ?? 0 : 1;
  const who = audience === "all" ? `all ${total} users` : audience === "role"
    ? `${count} ${roles.find((r) => r.value === role)?.label ?? role} user${count === 1 ? "" : "s"}` : "this user";
  const preview = filled.find((l) => l.code === lang) ?? filled[0];

  function submit(fd: FormData) {
    if (!filled.length) return void toast.error("Write a title and a message in at least one language");
    if (!window.confirm(`Send this message to ${who}${byEmail ? ", also by email" : ""}?`)) return;
    start(async () => {
      const r = await sendBroadcast(fd);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Sent");
      formRef.current?.reset();
      setText({});
      setByEmail(false);
      router.refresh();
    });
  }

  return (
    <form ref={formRef} action={submit} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="audience">Send to</Label>
          <NativeSelect id="audience" name="audience" value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)} className="w-full">
            <option value="all">Everyone ({total})</option>
            <option value="role">Everyone with one role</option>
            <option value="user">One user</option>
          </NativeSelect>
        </div>
        {audience === "role" && (
          <div className="space-y-1.5">
            <Label htmlFor="role">Role</Label>
            <NativeSelect id="role" name="role" value={role} onChange={(e) => setRole(e.target.value)} className="w-full">
              {roles.map((r) => <option key={r.value} value={r.value}>{r.label} ({roleCounts[r.value] ?? 0})</option>)}
            </NativeSelect>
          </div>
        )}
        {audience === "user" && (
          <div className="space-y-1.5">
            <Label htmlFor="email">User&apos;s email</Label>
            <Input id="email" name="email" type="email" placeholder="name@example.com" required />
          </div>
        )}
      </div>

      <div>
        <div className="mb-3 flex flex-wrap gap-1" role="tablist" aria-label="Language">
          {LANGS.map((l) => {
            const done = filled.some((f) => f.code === l.code);
            return (
              <button key={l.code} type="button" role="tab" aria-selected={lang === l.code} onClick={() => setLang(l.code)}
                className={cn("min-h-9 rounded-md border px-3 text-sm", lang === l.code ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}>
                {l.label}{done && " ✓"}
              </button>
            );
          })}
        </div>
        {/* All three languages stay in the form; only the chosen one is shown */}
        {LANGS.map((l) => (
          <div key={l.code} className={cn("space-y-3", lang !== l.code && "hidden")}>
            <div className="space-y-1.5">
              <Label htmlFor={`title_${l.code}`}>Title ({l.label})</Label>
              <Input id={`title_${l.code}`} name={`title_${l.code}`} maxLength={120}
                value={text[`title_${l.code}`] ?? ""} onChange={(e) => set(`title_${l.code}`, e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`body_${l.code}`}>Message ({l.label})</Label>
              <Textarea id={`body_${l.code}`} name={`body_${l.code}`} rows={4} maxLength={1000}
                value={text[`body_${l.code}`] ?? ""} onChange={(e) => set(`body_${l.code}`, e.target.value)} />
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="link">Link (optional)</Label>
        <Input id="link" name="link" placeholder="/dashboard/chat or https://…" maxLength={300} />
        <p className="text-xs text-muted-foreground">Where the notification opens when pressed.</p>
      </div>

      <label htmlFor="send_email" className="flex cursor-pointer items-start gap-3 rounded-md border p-3 hover:bg-accent/40">
        <input id="send_email" name="send_email" type="checkbox" checked={byEmail} onChange={(e) => setByEmail(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" />
        <span>
          <span className="block text-sm font-medium">Also send by email</span>
          <span className="block text-xs text-muted-foreground">
            In each person&apos;s language. Messages to many people skip those who turned off &quot;News from BizMind&quot; emails.
            Your email service may limit how many emails go out each day.
          </span>
        </span>
      </label>

      {preview && (
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Preview</p>
          <div className="flex max-w-md gap-3 rounded-md border bg-brand-50/50 p-3 dark:bg-brand-950/20">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/40">
              <Megaphone className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold">{text[`title_${preview.code}`]}</p>
              <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted-foreground">{text[`body_${preview.code}`]}</p>
            </div>
          </div>
        </div>
      )}

      <Button type="submit" disabled={pending || !filled.length}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        Send to {who}
      </Button>
    </form>
  );
}
