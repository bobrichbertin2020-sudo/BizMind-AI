import { toUiLang, type UiLang } from "@/lib/ai/language";
import { renderNotification } from "@/lib/notifications";
import { SITE } from "@/lib/site";

/** The email version of a notification, in the reader's language. */

const T: Record<UiLang, { hello: (n: string) => string; open: string; why: string; settings: string; contact: string }> = {
  en: {
    hello: (n) => (n ? `Hello ${n},` : "Hello,"),
    open: "Open BizMind",
    why: "You get this email because you have a BizMind AI account.",
    settings: "Choose which emails you get",
    contact: "Questions? Write to us at",
  },
  rw: {
    hello: (n) => (n ? `Muraho ${n},` : "Muraho,"),
    open: "Fungura BizMind",
    why: "Mwakiriye iyi imeli kuko mufite konti kuri BizMind AI.",
    settings: "Hitamo imeli mushaka kwakira",
    contact: "Mufite ikibazo? Mutwandikire kuri",
  },
  fr: {
    hello: (n) => (n ? `Bonjour ${n},` : "Bonjour,"),
    open: "Ouvrir BizMind",
    why: "Vous recevez cet e-mail parce que vous avez un compte BizMind AI.",
    settings: "Choisir les e-mails que vous recevez",
    contact: "Des questions ? Écrivez-nous à",
  },
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Only links inside the app or https links; anything else opens the dashboard. */
function absoluteLink(link: string | null | undefined, base: string): string {
  if (link && link.startsWith("https://")) return link;
  if (link && link.startsWith("/") && !link.startsWith("//")) return base + link;
  return base + "/dashboard";
}

export function buildNotificationEmail(
  n: { type: string; data: unknown; link: string | null },
  reader: { fullName: string | null; language: string | null },
  baseUrl: string,
): { subject: string; html: string; text: string } {
  const lang = toUiLang(reader.language);
  const t = T[lang];
  const { title, body } = renderNotification(n, lang);
  const base = baseUrl.replace(/\/+$/, "");
  const href = absoluteLink(n.link, base);
  const settingsHref = `${base}/dashboard/settings?tab=notifications`;
  const firstName = (reader.fullName ?? "").trim().split(/\s+/)[0] ?? "";

  const text = [
    t.hello(firstName), "", title, "", body, "", `${t.open}: ${href}`, "", "—",
    t.why, `${t.settings}: ${settingsHref}`, `${t.contact} ${SITE.email}`,
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f6f5;font-family:Arial,Helvetica,sans-serif;color:#111827">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f5;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb">
<tr><td style="padding:20px 24px;border-bottom:1px solid #e5e7eb;font-size:18px;font-weight:bold;color:#16a34a">${esc(SITE.name)}</td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 16px;font-size:15px">${esc(t.hello(firstName))}</p>
<h1 style="margin:0 0 8px;font-size:19px;line-height:1.35">${esc(title)}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.55;color:#374151;white-space:pre-line">${esc(body)}</p>
<a href="${esc(href)}" style="display:inline-block;background:#16a34a;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 20px;border-radius:8px">${esc(t.open)}</a>
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.5;color:#6b7280">
${esc(t.why)}<br>
<a href="${esc(settingsHref)}" style="color:#16a34a">${esc(t.settings)}</a><br>
${esc(t.contact)} <a href="mailto:${esc(SITE.email)}" style="color:#16a34a">${esc(SITE.email)}</a>
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;

  return { subject: title, html, text };
}
