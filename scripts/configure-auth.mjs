#!/usr/bin/env node
/**
 * Applies BizMind's sign-in settings to the Supabase project, from .env.local:
 *   - Continue with Google (client id + secret)
 *   - Custom email sender (SMTP, e.g. Resend) so verification emails arrive in seconds
 *   - The branded email templates in supabase/email-templates/ (with the 6-digit code)
 *   - Site URL + allowed redirect URLs, 6-digit codes, resend wait, manual account linking
 *
 *   npm run auth:configure            preview (changes nothing)
 *   npm run auth:configure -- --apply  apply
 *
 * Only settings whose keys are filled in are sent. Secrets are never printed.
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = resolve(root, ".env.local");
const env = { ...process.env };
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const val = (k) => (env[k] ?? "").trim();
const apply = process.argv.includes("--apply");

const token = val("SUPABASE_ACCESS_TOKEN");
const ref = (val("NEXT_PUBLIC_SUPABASE_URL").match(/^https:\/\/([a-z0-9]+)\.supabase\.co/) ?? [])[1];
if (!token) fail("SUPABASE_ACCESS_TOKEN is empty. Create one at https://supabase.com/dashboard/account/tokens and paste it in .env.local.");
if (!ref) fail("Couldn't read the project ref from NEXT_PUBLIC_SUPABASE_URL.");

const config = {};
const secretKeys = new Set();
const set = (key, value, secret = false) => { config[key] = value; if (secret) secretKeys.add(key); };

// --- Site URL and redirect URLs (email links + Google come back here) ---
const siteUrl = val("AUTH_SITE_URL").replace(/\/+$/, "");
if (siteUrl) {
  if (!/^https?:\/\//.test(siteUrl)) fail("AUTH_SITE_URL must start with https://");
  set("site_url", siteUrl);
  set("uri_allow_list", [...new Set([`${siteUrl}/**`, "http://localhost:3000/**"])].join(","));
}

// --- Email codes and resend wait ---
set("mailer_otp_length", 6);
set("mailer_otp_exp", 3600); // codes and links last 1 hour
set("smtp_max_frequency", 30); // seconds before the same person can ask for another email

// --- Custom email sender ---
const smtp = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_SENDER_EMAIL"].map(val);
if (smtp.every(Boolean)) {
  set("smtp_host", smtp[0]);
  set("smtp_port", smtp[1]);
  set("smtp_user", smtp[2]);
  set("smtp_pass", smtp[3], true);
  set("smtp_admin_email", smtp[4]);
  set("smtp_sender_name", val("SMTP_SENDER_NAME") || "BizMind AI");
  set("rate_limit_email_sent", 100); // per hour; only allowed with a custom sender
} else if (smtp.some(Boolean)) {
  fail("Fill in all of SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_SENDER_EMAIL (or leave them all empty).");
}

// --- Continue with Google ---
const [gid, gsecret] = [val("GOOGLE_CLIENT_ID"), val("GOOGLE_CLIENT_SECRET")];
if (gid && gsecret) {
  set("external_google_enabled", true);
  set("external_google_client_id", gid);
  set("external_google_secret", gsecret, true);
  set("security_manual_linking_enabled", true); // lets users connect Google in Settings
} else if (gid || gsecret) {
  fail("Fill in both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or leave both empty).");
}

// --- Email templates ---
const templates = [
  ["confirmation", "Confirm your BizMind AI account", "confirm-signup.html"],
  ["recovery", "Reset your BizMind AI password", "reset-password.html"],
  ["email_change", "Confirm your new email for BizMind AI", "change-email.html"],
  ["invite", "You're invited to BizMind AI", "invite.html"],
];
for (const [name, subject, file] of templates) {
  set(`mailer_subjects_${name}`, subject);
  set(`mailer_templates_${name}_content`, readFileSync(resolve(root, "supabase/email-templates", file), "utf8"));
}

// --- Send ---
const api = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
const current = await request("GET");
// Keep redirect URLs already allowed in Supabase; only add ours
if (config.uri_allow_list) {
  const existing = String(current.uri_allow_list ?? "").split(",").map((u) => u.trim()).filter(Boolean);
  config.uri_allow_list = [...new Set([...existing, ...config.uri_allow_list.split(",")])].join(",");
}

console.log(`Supabase project: ${ref}\n`);
const show = (k, v) => (secretKeys.has(k) ? "(secret)" : k.includes("_content") ? `(${String(v).length} characters)` : JSON.stringify(v));
let changes = 0;
for (const [k, v] of Object.entries(config)) {
  const same = !secretKeys.has(k) && String(current[k] ?? "") === String(v);
  if (!same) changes++;
  console.log(`${same ? "  =" : "  ~"} ${k}: ${show(k, v)}`);
}
console.log(`\n${changes} setting(s) to change. ~ = will change, = = already set.`);
if (!gid) console.log("Google: not configured yet (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are empty).");
if (!smtp[0]) console.log("Email sender: not configured yet (SMTP_* are empty) — Supabase's slow test sender stays on.");
if (!siteUrl) console.log("Site URL: AUTH_SITE_URL is empty — left as it is in Supabase.");

if (!apply) {
  console.log("\nPreview only. Run `npm run auth:configure -- --apply` to apply.");
  process.exit(0);
}
await request("PATCH", config);
console.log("\nApplied.");

async function request(method, body) {
  const res = await fetch(api, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) fail(`Supabase answered ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : {};
}
function fail(msg) {
  console.error(`✖ ${msg}`);
  process.exit(1);
}
