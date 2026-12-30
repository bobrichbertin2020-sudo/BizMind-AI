#!/usr/bin/env node
/**
 * Responsive check: opens every page at 7 screen sizes (signed out, as a user, as an admin) and
 * reports layout problems. Needs the dev server running (npm run dev).
 *
 *   npm run audit:responsive                 all pages, all sizes
 *   npm run audit:responsive -- --only=chat  only pages whose path contains "chat"
 *   npm run audit:responsive -- --sizes=phone-360,iphone-390   only these sizes
 *
 * Flags: page wider than the screen (sideways scrolling), text fields under 16px on phones
 * (iPhone zooms in), and tap targets smaller than 36px on phones. Screenshots go to
 * .responsive-audit/ (git-ignored). Temporary test accounts are created and always deleted.
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { chromium } from "@playwright/test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const env = { ...process.env };
const envFile = resolve(root, ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const BASE = env.AUDIT_BASE_URL || "http://localhost:3000";
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const sizesArg = process.argv.find((a) => a.startsWith("--sizes="))?.slice(8).split(",");
const OUT = resolve(root, ".responsive-audit");

const ALL_SIZES = [
  { name: "phone-360", width: 360, height: 740, phone: true },
  { name: "iphone-390", width: 390, height: 844, phone: true },
  { name: "phone-landscape", width: 740, height: 360, phone: true },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "tablet-landscape-1024", width: 1024, height: 768 },
  { name: "laptop-1440", width: 1440, height: 900 },
  { name: "desktop-1920", width: 1920, height: 1080 },
];

const service = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const created = [];

async function makeUser(role) {
  const email = `responsive-audit-${role.toLowerCase()}-${Date.now()}@example.com`;
  const password = `Aa1-${randomUUID()}`;
  const { data, error } = await service.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: role === "PLATFORM_ADMIN" ? "Audit Admin" : "Audit Entrepreneur" },
  });
  if (error) throw error;
  created.push(data.user.id);
  await service.from("profiles").update({ role, onboarding_completed: true, full_name: data.user.user_metadata.full_name }).eq("id", data.user.id);
  // Session cookies exactly as the app sets them
  const jar = new Map();
  const sb = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (cs) => cs.forEach((c) => jar.set(c.name, c.value)) },
  });
  const { error: e2 } = await sb.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  const host = new URL(BASE).hostname;
  return { id: data.user.id, cookies: [...jar].map(([name, value]) => ({ name, value, domain: host, path: "/" })) };
}

async function seed(userId) {
  const { data: conv } = await service.from("ai_conversations").insert({ user_id: userId, title: "Bakery in Musanze with 3,000,000 RWF" }).select("id").single();
  const long = "Here is a **startup budget** for a small bakery in Musanze:\n\n| Item | Cost (RWF) | Notes |\n|---|---:|---|\n| Oven (gas, 2 deck) | 1,200,000 | Second-hand from Kigali |\n| Mixer and trays | 350,000 | |\n| Rent, 3 months | 450,000 | Near the bus park |\n| First flour and sugar stock | 300,000 | Buy from a wholesaler |\n| Business registration (RDB) | 0 | Free online |\n\nTotal: **2,300,000 RWF**, leaving 700,000 RWF as working capital.\n\n```\nBreak-even ≈ fixed costs / (price − variable cost) = 420,000 / (500 − 300) = 2,100 loaves a month\n```";
  await service.from("ai_messages").insert([
    { conversation_id: conv.id, role: "user", content: "I want to open a bakery in Musanze with 3,000,000 RWF. What do I need?" },
    { conversation_id: conv.id, role: "assistant", content: long },
  ]);
  const { data: idea } = await service.from("business_ideas").insert({
    user_id: userId, conversation_id: conv.id, title: "Musanze Fresh Bakery", summary: "Bread and pastries near the bus park for travellers and students.",
    industry_name: "Food & beverage", location: "Musanze", startup_cost_rwf: 3000000, monthly_revenue_rwf: 1200000,
    target_customers: "Travellers, students, nearby shops", revenue_model: "Retail sales and supplying shops",
  }).select("id").single();
  // A business with a plan, for the plan and money pages
  const { data: biz } = await service.from("businesses").insert({ owner_id: userId, name: "Musanze Fresh Bakery", status: "ACTIVE" }).select("id").single();
  const { data: plan } = await service.rpc("create_business_plan", {
    p_business: biz.id, p_title: "Bakery plan for 2027", p_source: "new",
    p_content: { executive_summary: "Bread and pastries near the Musanze bus park.", marketing: ["WhatsApp status", "Flyers at the bus park"], milestones: [{ when: "Month 1", what: "Open the shop" }] },
  });
  // Stock for the inventory page (one low, one out of stock, one with a long name)
  const { data: sup } = await service.from("suppliers").insert({ business_id: biz.id, name: "Kimironko wholesale flour and sugar suppliers", phone: "0788 000 000" }).select("id").single();
  const { error: invErr } = await service.from("inventory_items").insert([
    { business_id: biz.id, name: "Wheat flour", unit: "kg", unit_cost: 1100, selling_price: 0, quantity_in_stock: 120, reorder_point: 50, supplier_id: sup.id, category: "Ingredients" },
    { business_id: biz.id, name: "Sugar", unit: "kg", unit_cost: 1500, selling_price: 0, quantity_in_stock: 8, reorder_point: 20, supplier_id: sup.id, category: null },
    { business_id: biz.id, name: "Paper bags for bread and pastries, large size with logo", unit: "piece", unit_cost: 50, selling_price: 0, quantity_in_stock: 0, reorder_point: 200, supplier_id: null, category: "Packaging" },
  ]);
  if (invErr) throw invErr;
  const day = new Date().toISOString().slice(0, 10);
  const { error: txErr } = await service.from("transactions").insert([
    { business_id: biz.id, type: "INCOME", amount: 450000, transaction_date: day, description: "Bread sales at the bus park", created_by: userId, currency: "RWF" },
    { business_id: biz.id, type: "EXPENSE", amount: 180000, transaction_date: day, description: "Flour and sugar", created_by: userId, currency: "RWF" },
    { business_id: biz.id, type: "EXPENSE", amount: 120000, transaction_date: day, description: "Rent", created_by: userId, currency: "RWF" },
  ]);
  if (txErr) throw txErr;
  return { chat: conv.id, idea: idea.id, business: biz.id, plan };
}

function routes(ids) {
  const pub = ["/", "/auth/login", "/auth/register", "/auth/forgot-password", "/contact", "/privacy", "/terms"].map((p) => ({ path: p, as: "guest" }));
  const user = ["/dashboard", "/dashboard/chat", `/dashboard/chat/${ids.chat}`, "/dashboard/ideas", `/dashboard/ideas/${ids.idea}`,
    "/dashboard/business", "/dashboard/business/new", "/dashboard/finance", "/dashboard/inventory", "/dashboard/market",
    "/dashboard/plans", `/dashboard/plans/${ids.plan}`, `/dashboard/plans/${ids.plan}/edit`, `/dashboard/plans/idea/${ids.idea}/edit`,
    `/dashboard/business/${ids.business}`, `/dashboard/finance?business=${ids.business}`, `/dashboard/inventory?business=${ids.business}`, `/dashboard/inventory?idea=${ids.idea}`, `/dashboard/reports?business=${ids.business}`, `/dashboard/reports?idea=${ids.idea}`, "/dashboard/reports", "/dashboard/settings", "/dashboard/notifications", "/dashboard/subscription", "/dashboard/discover", "/dashboard/advisor", "/contact",
    "/onboarding"].map((p) => ({ path: p, as: "user" }));
  const admin = ["/admin", "/admin/ai", "/admin/ai?tab=prompts", "/admin/ai?tab=releases", "/admin/ai?tab=proposals", "/admin/users", "/admin/businesses",
    "/admin/billing", "/admin/billing?tab=payments", "/admin/billing?tab=providers", "/admin/research", "/admin/research?tab=insights", "/admin/reference", "/admin/notifications", "/admin/audit"].map((p) => ({ path: p, as: "admin" }));
  return [...pub, ...user, ...admin].filter((r) => !only || r.path.includes(only));
}

/** Runs in the page: finds what breaks the layout at this size. */
function inspect(phone) {
  const vw = window.innerWidth;
  const scrollsSideways = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX;
      if ((ox === "auto" || ox === "scroll" || ox === "hidden" || ox === "clip") && p.getBoundingClientRect().right <= vw + 1) return true;
    }
    return false;
  };
  const label = (el) => {
    const t = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ").slice(0, 40);
    const cls = (el.getAttribute("class") || "").split(" ").slice(0, 3).join(".");
    return `<${el.tagName.toLowerCase()}${cls ? "." + cls : ""}>${t ? ` "${t}"` : ""}`;
  };
  // On screen: has a size, isn't hidden, and isn't parked off-screen (e.g. the closed menu drawer)
  const visible = (el) => {
    const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && r.right > 0 && r.left < vw && s.visibility !== "hidden" && s.display !== "none";
  };

  const overflow = document.documentElement.scrollWidth - vw;
  const wide = [];
  if (overflow > 1) {
    for (const el of document.body.querySelectorAll("*")) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 && !scrollsSideways(el)) {
        // report the outermost offender only
        if (!wide.some((w) => w.el.contains(el))) wide.push({ el, right: Math.round(r.right) });
      }
      if (wide.length > 6) break;
    }
  }
  const smallText = phone ? [...document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select")]
    .filter(visible).filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).map(label) : [];
  const smallTaps = phone ? [...document.querySelectorAll("a[href], button, [role=button], input[type=checkbox], [role=tab]")]
    .filter(visible)
    // a link wrapped around a button is tapped through the button, which is measured on its own
    .filter((el) => !(el.matches("a") && el.querySelector("button")))
    .filter((el) => {
      // A tick box inside a big enough <label>: tapping anywhere on the label works
      const target = el.matches("input[type=checkbox]") && el.closest("label") ? el.closest("label") : el;
      const r = target.getBoundingClientRect();
      return (r.height < 36 || (r.width < 36 && target === el)) && !el.closest("p, li, td");
    })
    .map(label) : [];
  // Areas that scroll sideways (the dashboard scrolls inside <main>, so the page itself never does).
  // Tables and code blocks are meant to scroll; anything else is a layout problem.
  const intended = (el) => el.matches("pre, .overflow-x-auto, .scrollbar-hide, [data-scroll-x]") || !!el.querySelector(":scope > table");
  const sideways = [...document.querySelectorAll("body *")].filter((el) => {
    const ox = getComputedStyle(el).overflowX;
    return (ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 1 && visible(el) && !intended(el);
  }).map((el) => {
    const box = el.getBoundingClientRect();
    const culprit = [...el.querySelectorAll("*")].filter(visible).find((c) => c.getBoundingClientRect().right > box.right + 1 && !c.closest("pre, table"));
    return `${label(el)} scrolls ${el.scrollWidth - el.clientWidth}px${culprit ? ` because of ${label(culprit)}` : ""}`;
  });
  return {
    overflowPx: Math.max(0, overflow),
    sideways: sideways.slice(0, 5),
    wide: wide.map((w) => `${label(w.el)} ends at ${w.right}px`),
    smallText: [...new Set(smallText)].slice(0, 8),
    smallTaps: [...new Set(smallTaps)].slice(0, 10),
    smallTapCount: smallTaps.length,
  };
}

const SIZES = sizesArg ? ALL_SIZES.filter((s) => sizesArg.includes(s.name)) : ALL_SIZES;
let browser;
try {
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Supabase settings missing in .env.local");
  const ping = await fetch(BASE).catch(() => null);
  if (!ping) throw new Error(`${BASE} isn't reachable. Start the dev server with npm run dev.`);

  const [user, admin] = await Promise.all([makeUser("INDIVIDUAL_USER"), makeUser("PLATFORM_ADMIN")]);
  const ids = await seed(user.id);
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  browser = await chromium.launch();
  const report = [];
  const list = routes(ids);
  for (const size of SIZES) {
    const contexts = {};
    for (const who of ["guest", "user", "admin"]) {
      contexts[who] = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: !!size.phone, hasTouch: !!size.phone, deviceScaleFactor: 1 });
      if (who !== "guest") await contexts[who].addCookies((who === "user" ? user : admin).cookies);
    }
    for (const r of list) {
      const page = await contexts[r.as].newPage();
      try {
        await page.goto(BASE + r.path, { waitUntil: "load", timeout: 60000 });
        // Most pages go quiet quickly; the idea workspace keeps writing sections with the AI, so don't wait forever
        await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(400);
        const found = await page.evaluate(inspect, !!size.phone);
        const name = `${size.name}__${r.as}${r.path.replace(/[^a-z0-9]+/gi, "_")}`.slice(0, 120);
        await page.screenshot({ path: resolve(OUT, `${name}.png`), fullPage: true });
        const finalPath = new URL(page.url()).pathname;
        report.push({ size: size.name, as: r.as, path: r.path, landedOn: finalPath !== r.path.split("?")[0] ? finalPath : undefined, ...found });
      } catch (e) {
        report.push({ size: size.name, as: r.as, path: r.path, error: e.message.slice(0, 160) });
      } finally {
        await page.close();
      }
    }
    for (const c of Object.values(contexts)) await c.close();
    process.stdout.write(`${size.name} ✓  `);
  }
  console.log("\n");
  writeFileSync(resolve(OUT, "report.json"), JSON.stringify(report, null, 2));

  // ---- summary ----
  const problems = report.filter((r) => r.error || r.overflowPx > 1 || r.sideways?.length || r.smallText?.length || r.smallTapCount);
  const byPage = new Map();
  for (const r of problems) {
    const k = `${r.as} ${r.path.replace(ids.chat, "[chat]").replace(ids.idea, "[idea]")}`;
    if (!byPage.has(k)) byPage.set(k, []);
    byPage.get(k).push(r);
  }
  for (const [k, rs] of byPage) {
    console.log(`■ ${k}`);
    for (const r of rs) {
      const bits = [];
      if (r.error) bits.push(`ERROR ${r.error}`);
      if (r.overflowPx > 1) bits.push(`${r.overflowPx}px too wide: ${r.wide.join("; ")}`);
      if (r.sideways?.length) bits.push(`sideways scroll: ${r.sideways.join("; ")}`);
      if (r.smallText?.length) bits.push(`fields <16px: ${r.smallText.join(", ")}`);
      if (r.smallTapCount) bits.push(`${r.smallTapCount} small tap targets, e.g. ${r.smallTaps.slice(0, 4).join(", ")}`);
      console.log(`   ${r.size}: ${bits.join(" | ")}`);
    }
  }
  const pages = new Set(report.map((r) => `${r.as}${r.path}`)).size;
  const overflowing = report.filter((r) => r.overflowPx > 1 || r.sideways?.length).length;
  console.log(`\nChecked ${pages} pages × ${SIZES.length} sizes. Too wide: ${overflowing}. Fields that zoom on iPhone: ${report.filter((r) => r.smallText?.length).length}. Pages with small tap targets: ${report.filter((r) => r.smallTapCount).length}. Errors: ${report.filter((r) => r.error).length}.`);
  console.log(`Screenshots and report.json: ${OUT}`);
} catch (e) {
  console.error("✖", e.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const id of created) {
    await service.from("businesses").delete().eq("owner_id", id);
    await service.auth.admin.deleteUser(id); // cascades to their chats and ideas
  }
  if (created.length) console.log(`Removed ${created.length} temporary test accounts.`);
}
