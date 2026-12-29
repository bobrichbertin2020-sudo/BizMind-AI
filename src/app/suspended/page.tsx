import { redirect } from "next/navigation";
import Link from "next/link";
import { Home, ShieldOff } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SignOutButton } from "@/components/nav/sign-out-button";
import { SITE } from "@/lib/site";

export const metadata = { title: "Account suspended" };

export default async function SuspendedPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data } = await supabase.from("profiles").select("is_suspended, suspended_reason").eq("id", user.id).single();
  if (!data?.is_suspended) redirect("/dashboard");

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-muted/30">
      <Card className="max-w-md w-full">
        <CardContent className="p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-destructive/10 flex items-center justify-center">
            <ShieldOff className="h-7 w-7 text-destructive" />
          </div>
          <h1 className="text-xl font-bold">Your account is suspended</h1>
          {data.suspended_reason && (
            <p className="text-sm text-muted-foreground">Reason: {data.suspended_reason}</p>
          )}
          <p className="text-sm text-muted-foreground">
            If you think this is a mistake, please contact BizMind AI support:
          </p>
          <p className="text-sm">
            <a href={`mailto:${SITE.email}`} className="font-medium text-brand-600 hover:underline">{SITE.email}</a>
            <br />
            WhatsApp{" "}
            <a href={SITE.whatsappHref} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-600 hover:underline">{SITE.phone}</a>
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link href="/"><Button variant="ghost"><Home className="h-4 w-4" /> Home page</Button></Link>
            <SignOutButton />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
