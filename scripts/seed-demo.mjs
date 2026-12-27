#!/usr/bin/env node
// Create (or reset) two demo accounts:
//   - an entrepreneur who wants to start a business  -> /dashboard
//   - a platform admin                               -> /admin
//
//   node scripts/seed-demo.mjs
//
// Safe to re-run: existing demo users get a fresh password and their profile reset.
// Passwords are random each run and printed once. Uses SUPABASE_SERVICE_ROLE_KEY
// from .env.local (server-side key: never ship this script's output publicly).

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function loadEnv() {
  const env = { ...process.env };
  const file = join(root, ".env.local");
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !env[m[1]]) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  return env;
}

const env = loadEnv();
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local");
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const DEMO_USERS = [
  {
    label: "Entrepreneur (starting a business)",
    email: "demo.entrepreneur@bizmind.demo",
    full_name: "Demo Entrepreneur",
    phone: "+250788000001",
    role: "INDIVIDUAL_USER",
    portal: "/dashboard",
  },
  {
    label: "Platform admin",
    email: "demo.admin@bizmind.demo",
    full_name: "Demo Admin",
    phone: "+250788000002",
    role: "PLATFORM_ADMIN",
    portal: "/admin",
  },
];

function makePassword() {
  return "Demo-" + randomBytes(9).toString("base64url");
}

async function findUserByEmail(email) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

async function upsertDemoUser(u) {
  const password = makePassword();
  let user = await findUserByEmail(u.email);

  if (user) {
    const { error } = await admin.auth.admin.updateUserById(user.id, {
      password,
      email_confirm: true,
      user_metadata: { full_name: u.full_name, demo: true },
    });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email: u.email,
      password,
      email_confirm: true,
      user_metadata: { full_name: u.full_name, demo: true },
    });
    if (error) throw error;
    user = data.user;
  }

  // Service role: auth.uid() is NULL, so guard_profile_privileges lets the role through.
  const { error: pErr } = await admin.from("profiles").upsert({
    id: user.id,
    full_name: u.full_name,
    phone: u.phone,
    country_code: "RW",
    language: "en",
    role: u.role,
    onboarding_completed: true,
    is_suspended: false,
    suspended_at: null,
    suspended_reason: null,
    bio: u.role === "INDIVIDUAL_USER"
      ? "Aspiring entrepreneur in Kigali exploring a first business idea."
      : "Demo platform administrator account.",
  });
  if (pErr) throw pErr;

  return { ...u, password, id: user.id };
}

const results = [];
for (const u of DEMO_USERS) {
  results.push(await upsertDemoUser(u));
}

// Save passwords for the login page's one-click demo buttons (server-only env).
const envFile = join(root, ".env.local");
let envText = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
const setVar = (key, value) => {
  const line = `${key}=${value}`;
  const re = new RegExp(`^\\s*${key}\\s*=.*$`, "m");
  envText = re.test(envText) ? envText.replace(re, line) : envText.replace(/\s*$/, "\n") + line + "\n";
};
const byRole = Object.fromEntries(results.map((r) => [r.role, r.password]));
if (!/^\s*DEMO_LOGIN_ENABLED\s*=/m.test(envText)) setVar("DEMO_LOGIN_ENABLED", "true");
setVar("DEMO_ENTREPRENEUR_PASSWORD", byRole.INDIVIDUAL_USER);
setVar("DEMO_ADMIN_PASSWORD", byRole.PLATFORM_ADMIN);
writeFileSync(envFile, envText);
console.log("\nSaved demo passwords to .env.local (restart `npm run dev` to pick them up).");

const appUrl = env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
console.log("\nDemo accounts ready. Log in at " + appUrl + "/auth/login\n");
for (const r of results) {
  console.log(`  ${r.label}`);
  console.log(`    email:    ${r.email}`);
  console.log(`    password: ${r.password}`);
  console.log(`    portal:   ${appUrl}${r.portal}\n`);
}
