"use client";

import { Suspense, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Check, Languages, Loader2, User, Shield, Bell } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { cn, getInitials } from "@/lib/utils";
import { authCallbackUrl, friendlyAuthError } from "@/lib/auth/email-links";
import { ConnectedAccounts } from "@/components/auth/connected-accounts";
import type { Profile } from "@/types/database";
import { LANGUAGE_LABELS, toUiLang, UI_LANGS, type UiLang } from "@/lib/ai/language";
import { NOTIFICATION_SETTINGS, type NotificationSettingKey } from "@/lib/notifications";
import { Switch } from "@/components/ui/switch";

import type { Database } from "@/types/database";

const profileSchema = z.object({
  fullName: z.string().min(2, "Name must be at least 2 characters"),
  phone: z.string().optional(),
  bio: z.string().max(300, "Bio must be under 300 characters").optional(),
});

const SETTINGS_TABS = ["profile", "security", "notifications"] as const;

export default function SettingsPage() {
  return (
    <Suspense>
      <SettingsContent />
    </Suspense>
  );
}

function SettingsContent() {
  const tabParam = useSearchParams().get("tab");
  const startTab = (SETTINGS_TABS as readonly string[]).includes(tabParam ?? "") ? tabParam! : "profile";
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [sendingReset, setSendingReset] = useState(false);
  const [savingLang, setSavingLang] = useState<UiLang | null>(null);
  const [savingPref, setSavingPref] = useState<string | null>(null);
  const prefs = (profile?.notification_prefs ?? {}) as Record<string, boolean>;

  /** key is a kind ("stock") or its email switch ("email_stock"). */
  async function savePref(key: NotificationSettingKey | `email_${NotificationSettingKey}`, on: boolean) {
    if (!profile) return;
    const next = { ...prefs, [key]: on };
    setSavingPref(key);
    setProfile({ ...profile, notification_prefs: next }); // show the change at once
    const { error } = await createClient().from("profiles")
      .update({ notification_prefs: next, updated_at: new Date().toISOString() } as Database["public"]["Tables"]["profiles"]["Update"])
      .eq("id", profile.id);
    setSavingPref(null);
    if (error) {
      setProfile({ ...profile, notification_prefs: prefs });
      toast.error("Couldn't save: " + error.message);
    }
  }

  async function saveLanguage(lang: UiLang) {
    if (!profile || toUiLang(profile.language) === lang) return;
    setSavingLang(lang);
    const { error } = await createClient().from("profiles")
      .update({ language: lang, updated_at: new Date().toISOString() } as Database["public"]["Tables"]["profiles"]["Update"])
      .eq("id", profile.id);
    setSavingLang(null);
    if (error) return void toast.error("Couldn't save your language: " + error.message);
    setProfile({ ...profile, language: lang });
    toast.success(`Language set to ${LANGUAGE_LABELS[lang]}`);
  }

  const { register, handleSubmit, reset, formState: { errors, isSubmitting, isDirty } } = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
  });

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      setEmail(user.email || "");
      supabase.from("profiles").select("*").eq("id", user.id).single().then(({ data }) => {
        if (data) {
          const p = data as Profile;
          setProfile(p);
          reset({ fullName: p.full_name || "", phone: p.phone || "", bio: p.bio || "" });
        }
      });
    });
  }, [reset]);

  const onSaveProfile = handleSubmit(async (values) => {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { error } = await supabase.from("profiles").update({
      full_name: values.fullName,
      phone: values.phone || null,
      bio: values.bio || null,
      updated_at: new Date().toISOString(),
    } as Database["public"]["Tables"]["profiles"]["Update"]).eq("id", user.id);

    if (error) { toast.error("Failed to save: " + error.message); return; }
    reset(values); // saved values become the new baseline for Cancel
    toast.success("Profile updated!");
  });

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-muted-foreground text-sm mt-1">Manage your account and preferences.</p>
      </div>

      <Tabs defaultValue={startTab}>
        <TabsList>
          <TabsTrigger value="profile"><User className="h-4 w-4 mr-1.5" />Profile</TabsTrigger>
          <TabsTrigger value="security"><Shield className="h-4 w-4 mr-1.5" />Security</TabsTrigger>
          <TabsTrigger value="notifications"><Bell className="h-4 w-4 mr-1.5" />Notifications</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Profile Information</CardTitle>
              <CardDescription>Update your personal details.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={onSaveProfile} className="space-y-4">
                {/* Avatar */}
                <div className="flex items-center gap-4">
                  <Avatar className="h-16 w-16">
                    <AvatarFallback className="bg-brand-100 text-brand-700 text-xl font-bold">
                      {getInitials(profile?.full_name || "U")}
                    </AvatarFallback>
                  </Avatar>
                  <div>
                    <p className="text-sm font-medium">{profile?.full_name || "User"}</p>
                    <p className="text-xs text-muted-foreground">{email}</p>
                  </div>
                </div>

                <Separator />

                <div className="space-y-1.5">
                  <Label htmlFor="fullName">Full name</Label>
                  <Input id="fullName" {...register("fullName")} />
                  {errors.fullName && <p className="text-xs text-destructive">{errors.fullName.message}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="phone">Phone number</Label>
                  <Input id="phone" type="tel" placeholder="+250 7XX XXX XXX" {...register("phone")} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="bio">Bio</Label>
                  <Input id="bio" placeholder="Tell us about yourself..." {...register("bio")} />
                  {errors.bio && <p className="text-xs text-destructive">{errors.bio.message}</p>}
                </div>

                <div className="flex gap-3">
                  <Button type="button" variant="outline" disabled={isSubmitting || !isDirty} onClick={() => reset()}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={isSubmitting || !isDirty}>
                    {isSubmitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving...</> : "Save Changes"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="mt-4">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><Languages className="h-4 w-4" />Preferred language</CardTitle>
              <CardDescription>
                BizMind greets you in this language and uses it when it can&apos;t tell which language you wrote in.
                It always answers in the language you write in.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Preferred language">
                {UI_LANGS.map((l) => {
                  const active = !!profile && toUiLang(profile.language) === l;
                  return (
                    <button
                      key={l}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={!profile || !!savingLang}
                      onClick={() => saveLanguage(l)}
                      className={cn(
                        "flex min-h-11 items-center justify-between rounded-lg border px-3 py-2 text-sm transition-colors",
                        active ? "border-brand-500 bg-brand-50 font-medium dark:bg-brand-950/30" : "hover:bg-accent"
                      )}
                    >
                      {LANGUAGE_LABELS[l]}
                      {savingLang === l ? <Loader2 className="h-4 w-4 animate-spin" /> : active && <Check className="h-4 w-4 text-brand-600" />}
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="security" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Security</CardTitle>
              <CardDescription>Manage your password and account security.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="text-sm font-medium">Email address</p>
                <p className="text-sm text-muted-foreground mt-1">{email}</p>
              </div>
              <Separator />
              <ConnectedAccounts />
              <div>
                <p className="text-sm font-medium mb-2">Password</p>
                <Button variant="outline" size="sm" disabled={sendingReset || !email} onClick={async () => {
                  setSendingReset(true);
                  const supabase = createClient();
                  const { error } = await supabase.auth.resetPasswordForEmail(email, {
                    redirectTo: authCallbackUrl("/auth/reset-password"),
                  });
                  setSendingReset(false);
                  if (error) return void toast.error(friendlyAuthError(error));
                  toast.success(`Password reset email sent to ${email}. Check your inbox and spam folder.`);
                }}>
                  {sendingReset && <Loader2 className="h-4 w-4 animate-spin" />}
                  Send password reset email
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="notifications" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Notification Preferences</CardTitle>
              <CardDescription>
                Choose what appears under the bell, and what also comes by email{email ? <> to <span className="font-medium text-foreground break-all">{email}</span></> : null}.
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y">
              <div className="flex justify-end gap-3 pb-2 text-xs font-medium text-muted-foreground" aria-hidden>
                <span className="w-11 text-center">App</span>
                <span className="w-11 text-center">Email</span>
              </div>
              {NOTIFICATION_SETTINGS.map((n) => {
                const lang = toUiLang(profile?.language);
                const on = prefs[n.key] !== false;
                const emailKey = `email_${n.key}` as const;
                const emailDefault = "emailDefault" in n ? n.emailDefault : true;
                const emailOn = on && (prefs[emailKey] === undefined ? emailDefault : prefs[emailKey] !== false);
                return (
                  <div key={n.key} className="flex items-center justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <Label htmlFor={`pref-${n.key}`} className="text-sm font-medium">{n.label[lang]}</Label>
                      <p className="text-xs text-muted-foreground">{n.help[lang]}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      {(savingPref === n.key || savingPref === emailKey) && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                      <span className="flex w-11 justify-center">
                        <Switch id={`pref-${n.key}`} checked={on} disabled={!profile || !!savingPref}
                          aria-label={`${n.label.en}: in the app`}
                          onCheckedChange={(v) => savePref(n.key, v)} />
                      </span>
                      <span className="flex w-11 justify-center">
                        <Switch id={`pref-${emailKey}`} checked={emailOn} disabled={!profile || !!savingPref || !on}
                          aria-label={`${n.label.en}: by email`}
                          onCheckedChange={(v) => savePref(emailKey, v)} />
                      </span>
                    </div>
                  </div>
                );
              })}
              <p className="pt-3 text-xs text-muted-foreground">
                Your account, security and payments: always in the app and by email.
              </p>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
