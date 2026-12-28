"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Mail } from "lucide-react";
import type { UserIdentity } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { authCallbackUrl, friendlyAuthError } from "@/lib/auth/email-links";
import { GOOGLE_AUTH_ENABLED, GoogleIcon } from "@/components/auth/google-button";
import { Button } from "@/components/ui/button";

/** Settings → Security: which sign-in methods this account has, and connecting/removing Google. */
export function ConnectedAccounts() {
  const [identities, setIdentities] = useState<UserIdentity[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await createClient().auth.getUserIdentities();
    if (error) toast.error(friendlyAuthError(error));
    setIdentities(data?.identities ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!GOOGLE_AUTH_ENABLED) return null;
  if (!identities) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;

  const google = identities.find((i) => i.provider === "google");
  const hasPassword = identities.some((i) => i.provider === "email");

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">Ways to sign in</p>

      <div className="flex items-center justify-between rounded-lg border p-3">
        <div className="flex items-center gap-3 text-sm">
          <Mail className="h-4 w-4 text-muted-foreground" />
          <div>
            <p className="font-medium">Email and password</p>
            <p className="text-xs text-muted-foreground">
              {hasPassword ? "Set up" : "Not set up. Use \"Send password reset email\" below to create a password."}
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-lg border p-3">
        <div className="flex items-center gap-3 text-sm">
          <GoogleIcon />
          <div>
            <p className="font-medium">Google</p>
            <p className="text-xs text-muted-foreground">
              {google ? `Connected${google.identity_data?.email ? ` as ${google.identity_data.email}` : ""}` : "Not connected"}
            </p>
          </div>
        </div>
        {google ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || identities.length < 2}
            title={identities.length < 2 ? "Set a password first, so you can still sign in" : undefined}
            onClick={async () => {
              if (!confirm("Remove Google sign-in from this account? You'll sign in with your email and password.")) return;
              setBusy(true);
              const { error } = await createClient().auth.unlinkIdentity(google);
              setBusy(false);
              if (error) return void toast.error(friendlyAuthError(error));
              toast.success("Google sign-in removed.");
              void load();
            }}
          >
            Remove
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const { error } = await createClient().auth.linkIdentity({
                provider: "google",
                options: { redirectTo: `${authCallbackUrl("/dashboard/settings")}&via=google` },
              });
              if (error) {
                setBusy(false);
                toast.error(friendlyAuthError(error));
              }
            }}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Connect
          </Button>
        )}
      </div>
    </div>
  );
}
