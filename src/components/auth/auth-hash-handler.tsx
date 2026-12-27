"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Some Supabase links (sent from the dashboard, invites, older emails) put the sign-in itself
 * after "#": #access_token=…&refresh_token=…&type=recovery. The browser is the only place that
 * can read it, so this finishes the sign-in and sends the user to the right page.
 */
export function AuthHashHandler() {
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.includes("access_token=")) return;
    const params = new URLSearchParams(hash.slice(1));
    const access_token = params.get("access_token");
    const refresh_token = params.get("refresh_token");
    if (!access_token || !refresh_token) return;

    const type = params.get("type");
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    createClient().auth.setSession({ access_token, refresh_token }).then(({ error }) => {
      if (error) {
        window.location.replace("/auth/login?error=link_expired");
        return;
      }
      window.location.replace(type === "recovery" ? "/auth/reset-password" : "/dashboard/chat");
    });
  }, []);

  return null;
}
