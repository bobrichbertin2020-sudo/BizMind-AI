#!/usr/bin/env node
/**
 * Gives an existing account a staff role (default: platform admin).
 * The person must register and confirm their email first.
 *
 *   npm run make-admin -- you@example.com
 *   npm run make-admin -- you@example.com RESEARCH_ADMIN
 *
 * Uses SUPABASE_SERVICE_ROLE_KEY from .env.local. Records the change in audit_logs.
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = resolve(root, ".env.local");
const env = { ...process.env };
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const ROLES = ["PLATFORM_ADMIN", "RESEARCH_ADMIN", "SUPPORT_AGENT", "INDIVIDUAL_USER"];
const [email, role = "PLATFORM_ADMIN"] = process.argv.slice(2).filter((a) => a !== "--");
if (!email || !email.includes("@")) fail("Usage: npm run make-admin -- you@example.com [PLATFORM_ADMIN|RESEARCH_ADMIN|SUPPORT_AGENT]");
if (!ROLES.includes(role)) fail(`Role must be one of: ${ROLES.join(", ")}`);
if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local");

const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

// Find the account by email (paged; fine for small user counts)
let user = null;
for (let page = 1; !user; page++) {
  const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
  if (error) fail(error.message);
  user = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase()) ?? null;
  if (data.users.length < 200) break;
}
if (!user) fail(`No account with ${email}. Register on the site first, then run this again.`);
if (!user.email_confirmed_at) fail(`${email} hasn't confirmed its email yet. Confirm it first (that's the point of the test).`);

const { data: before } = await supabase.from("profiles").select("role").eq("id", user.id).single();
const { error } = await supabase.from("profiles").update({ role }).eq("id", user.id);
if (error) fail(error.message);
await supabase.from("audit_logs").insert({
  user_id: user.id,
  action: "profile.role_changed",
  resource_type: "profile",
  resource_id: user.id,
  metadata: { old_role: before?.role ?? null, new_role: role, via: "scripts/make-admin.mjs" },
}).then(({ error: e }) => e && console.warn(`(audit log not written: ${e.message})`));

console.log(`✔ ${email} is now ${role} (was ${before?.role ?? "unknown"}). Sign out and in again to open /admin.`);

function fail(msg) {
  console.error(`✖ ${msg}`);
  process.exit(1);
}
