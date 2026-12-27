#!/usr/bin/env node
// Apply Supabase migrations to the remote database.
//
//   npm run db:status    show which migrations are applied
//   npm run db:plan      dry run: list what db:push would apply
//   npm run db:push      apply new files in supabase/migrations/
//   npm run db:baseline  one-time: mark 001–009 as applied (they were run by hand)
//
// Reads SUPABASE_DB_URL from .env.local. The URL (it contains the DB password)
// is never printed.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(root, "node_modules", "supabase", "dist", "supabase.js");

function loadDbUrl() {
  if (process.env.SUPABASE_DB_URL) return process.env.SUPABASE_DB_URL;
  const envFile = join(root, ".env.local");
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*SUPABASE_DB_URL\s*=\s*(.*)\s*$/);
      if (m) return m[1].trim().replace(/^["']|["']$/g, "");
    }
  }
  return null;
}

/**
 * Passwords may contain URL-special characters (@ # / ? %…). The host starts after the
 * LAST "@", so percent-encode everything between "user:" and that "@".
 */
function normalizeDbUrl(raw) {
  const m = raw.match(/^(postgres(?:ql)?:\/\/)([^:/@]+):(.*)@([^@]+)$/);
  if (!m) return raw;
  const [, scheme, user, password, rest] = m;
  let decoded = password;
  try {
    decoded = decodeURIComponent(password); // already-encoded passwords stay correct
  } catch {}
  return `${scheme}${user}:${encodeURIComponent(decoded)}@${rest}`;
}

const rawUrl = loadDbUrl();
const url = rawUrl ? normalizeDbUrl(rawUrl) : null;
if (!url) {
  console.error(
    "SUPABASE_DB_URL is missing from .env.local.\n" +
      "Supabase Dashboard → Connect → Session pooler → copy the URI, put your DB password in it, and add:\n" +
      "  SUPABASE_DB_URL=postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres"
  );
  process.exit(1);
}
if (!existsSync(cli)) {
  console.error("Supabase CLI not installed. Run: npm install");
  process.exit(1);
}

const remote = `--remote=${url}`;
const mask = (s) => s.split(url).join("<SUPABASE_DB_URL>").split(rawUrl).join("<SUPABASE_DB_URL>");

function run(args) {
  const res = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: "utf8" });
  if (res.stdout) process.stdout.write(mask(res.stdout));
  if (res.stderr) process.stderr.write(mask(res.stderr));
  if (res.status !== 0) process.exit(res.status ?? 1);
}

const cmd = process.argv[2];
switch (cmd) {
  case "status":
    run(["migration", "list", remote]);
    break;
  case "plan":
    run(["db", "push", remote, "--include-all", "--dry-run"]);
    break;
  case "push":
    run(["db", "push", remote, "--include-all", "--yes"]);
    break;
  case "baseline": {
    // 001–009 were applied by hand through run_all.sql, so record them as applied.
    const versions = readdirSync(join(root, "supabase", "migrations"))
      .map((f) => f.match(/^(\d+)_/)?.[1])
      .filter((v) => v && Number(v) <= 9);
    run(["migration", "repair", ...versions, "--status", "applied", remote, "--yes"]);
    break;
  }
  case "query": {
    // node scripts/db.mjs query "<sql>"          read-only
    // node scripts/db.mjs query --write "<sql>"  allows changes (data fixes, not schema — use migrations)
    const write = process.argv.includes("--write");
    const sql = process.argv.slice(3).filter((a) => a !== "--write").join(" ");
    if (!sql) {
      console.error('Usage: node scripts/db.mjs query [--write] "<sql>"');
      process.exit(1);
    }
    run(["db", "query", sql, remote, ...(write ? ["--yes"] : ["--read-only"])]);
    break;
  }
  default:
    console.error("Usage: node scripts/db.mjs <status|plan|push|baseline|query>");
    process.exit(1);
}
