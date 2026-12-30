import { toUiLang, type UiLang } from "@/lib/ai/language";

/**
 * Notification texts. The database stores only `type` + `data` (migration 032);
 * the words are made here, in the reader's language, so changing language
 * changes old notifications too. Admin messages carry their own text.
 */

export type NotificationIcon = "sparkles" | "package" | "clock" | "megaphone" | "user" | "shield" | "card" | "alert";

export type RenderedNotification = { title: string; body: string; icon: NotificationIcon };

/** Settings → Notifications: kinds a user can switch off (account and security are always on). */
export const NOTIFICATION_SETTINGS = [
  { key: "ai_tasks", label: { en: "AI work finished", rw: "Imirimo ya AI yarangiye", fr: "Travail de l'IA terminé" },
    help: { en: "When BizMind finishes or updates the plan, report and other parts of an idea.", rw: "Iyo BizMind irangije cyangwa ivuguruye gahunda, raporo n'ibindi bice by'igitekerezo.", fr: "Quand BizMind termine ou met à jour le plan, le rapport et les autres parties d'une idée." } },
  { key: "stock", label: { en: "Low stock", rw: "Ibicuruzwa bigiye gushira", fr: "Stock faible" },
    help: { en: "When an item falls to its reorder level.", rw: "Iyo igicuruzwa kigeze ku rugero rwo kongera kugura.", fr: "Quand un article atteint son seuil de réapprovisionnement." } },
  { key: "reports", label: { en: "Monthly business report", rw: "Raporo y'ukwezi y'ubucuruzi", fr: "Rapport mensuel de l'entreprise" },
    help: { en: "On the 1st of each month, when last month's report is ready. Email is off unless you switch it on.", rw: "Ku itariki ya 1 ya buri kwezi, iyo raporo y'ukwezi gushize yateguwe. Email ntiyoherezwa keretse uyifunguye.", fr: "Le 1er de chaque mois, quand le rapport du mois dernier est prêt. L'e-mail est désactivé sauf si vous l'activez." },
    emailDefault: false },
  { key: "chats", label: { en: "Chat deletion reminders", rw: "Kwibutsa gusiba ibiganiro", fr: "Rappels de suppression des discussions" },
    help: { en: "8 hours before an unsaved chat is deleted.", rw: "Amasaha 8 mbere y'uko ikiganiro kitabitswe gisibwa.", fr: "8 heures avant la suppression d'une discussion non enregistrée." } },
  { key: "news", label: { en: "News from BizMind", rw: "Amakuru ya BizMind", fr: "Nouvelles de BizMind" },
    help: { en: "New features and messages from the BizMind team.", rw: "Ibintu bishya n'ubutumwa bw'ikipe ya BizMind.", fr: "Nouvelles fonctionnalités et messages de l'équipe BizMind." } },
] as const;

export type NotificationSettingKey = (typeof NOTIFICATION_SETTINGS)[number]["key"];

type Data = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

const ROLE: Record<string, Record<UiLang, string>> = {
  PLATFORM_ADMIN: { en: "platform admin", rw: "umuyobozi wa platform", fr: "administrateur de la plateforme" },
  RESEARCH_ADMIN: { en: "research admin", rw: "umuyobozi w'ubushakashatsi", fr: "administrateur de la recherche" },
  SUPPORT_AGENT: { en: "support agent", rw: "ushinzwe gufasha abakiriya", fr: "agent d'assistance" },
  ORGANIZATION_OWNER: { en: "organisation owner", rw: "nyiri ikigo", fr: "propriétaire de l'organisation" },
  BUSINESS_MANAGER: { en: "business manager", rw: "umuyobozi w'ubucuruzi", fr: "gestionnaire d'entreprise" },
  BUSINESS_STAFF: { en: "business staff", rw: "umukozi w'ubucuruzi", fr: "employé" },
  INDIVIDUAL_USER: { en: "user", rw: "ukoresha", fr: "utilisateur" },
};

const SECTION: Record<string, Record<UiLang, string>> = {
  market: { en: "market research", rw: "ubushakashatsi ku isoko", fr: "étude de marché" },
  plan: { en: "business plan", rw: "gahunda y'ubucuruzi", fr: "plan d'affaires" },
  finance: { en: "money plan", rw: "igenamigambi ry'amafaranga", fr: "plan financier" },
  inventory: { en: "inventory list", rw: "urutonde rw'ibikenewe", fr: "liste d'inventaire" },
  report: { en: "feasibility report", rw: "raporo y'ishoboka", fr: "rapport de faisabilité" },
};

type Template = (d: Data, l: UiLang) => RenderedNotification;

const MONTHS: Record<UiLang, string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  rw: ["Mutarama", "Gashyantare", "Werurwe", "Mata", "Gicurasi", "Kamena", "Nyakanga", "Kanama", "Nzeri", "Ukwakira", "Ugushyingo", "Ukuboza"],
  fr: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
};
/** "2026-11" → "November 2026" */
function monthName(ym: string, l: UiLang): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  return m ? `${MONTHS[l][Number(m[2]) - 1] ?? m[2]} ${m[1]}` : ym;
}

const T: Record<string, Template> = {
  welcome: (_d, l) => ({
    icon: "sparkles",
    title: { en: "Welcome to BizMind AI!", rw: "Murakaza neza kuri BizMind AI!", fr: "Bienvenue sur BizMind AI !" }[l],
    body: {
      en: "Start a chat and tell the advisor your budget, skills and location: it will suggest business ideas that fit you.",
      rw: "Tangira ikiganiro, ubwire umujyanama amafaranga ufite, ubumenyi bwawe n'aho uri: azakugira inama ku bitekerezo by'ubucuruzi bikubereye.",
      fr: "Lancez une discussion et indiquez au conseiller votre budget, vos compétences et votre lieu : il vous proposera des idées d'entreprise adaptées.",
    }[l],
  }),
  account_role: (d, l) => {
    const role = ROLE[s(d.role)]?.[l] ?? s(d.role);
    return {
      icon: "user",
      title: { en: "Your account was updated", rw: "Konti yawe yavuguruwe", fr: "Votre compte a été mis à jour" }[l],
      body: { en: `Your role is now: ${role}.`, rw: `Uruhare rwawe ubu ni: ${role}.`, fr: `Votre rôle est maintenant : ${role}.` }[l],
    };
  },
  account_unsuspended: (_d, l) => ({
    icon: "shield",
    title: { en: "Your account is active again", rw: "Konti yawe yongeye gukora", fr: "Votre compte est de nouveau actif" }[l],
    body: { en: "You can use BizMind AI as usual. Welcome back!", rw: "Mushobora gukoresha BizMind AI nk'uko bisanzwe. Murakaza neza!", fr: "Vous pouvez utiliser BizMind AI comme d'habitude. Bon retour !" }[l],
  }),
  low_stock: (d, l) => {
    const item = s(d.item), qty = `${s(d.quantity)} ${s(d.unit)}`.trim(), re = `${s(d.reorder_point)} ${s(d.unit)}`.trim();
    return {
      icon: "package",
      title: { en: `Low stock: ${item}`, rw: `Ibicuruzwa bigiye gushira: ${item}`, fr: `Stock faible : ${item}` }[l],
      body: {
        en: `${qty} left in ${s(d.business)} (reorder at ${re}). Time to buy more.`,
        rw: `Hasigaye ${qty} muri ${s(d.business)} (kongera kugura ni kuri ${re}). Ni igihe cyo kongera kugura.`,
        fr: `Il reste ${qty} dans ${s(d.business)} (seuil : ${re}). Pensez à réapprovisionner.`,
      }[l],
    };
  },
  monthly_report: (d, l) => {
    const biz = s(d.business), month = monthName(s(d.month), l);
    const n = (v: unknown) => Math.round(Number(v) || 0).toLocaleString("en-US");
    const profit = Number(d.profit) || 0;
    return {
      icon: "sparkles",
      title: { en: `${month} report: ${biz}`, rw: `Raporo ya ${month}: ${biz}`, fr: `Rapport de ${month} : ${biz}` }[l],
      body: {
        en: `Money in ${n(d.income)} RWF, money out ${n(d.expenses)} RWF, ${profit >= 0 ? "profit" : "loss"} ${n(Math.abs(profit))} RWF. Open the report to see more.`,
        rw: `Amafaranga yinjiye ${n(d.income)} RWF, ayasohotse ${n(d.expenses)} RWF, ${profit >= 0 ? "inyungu" : "igihombo"} ${n(Math.abs(profit))} RWF. Fungura raporo urebe byinshi.`,
        fr: `Entrées ${n(d.income)} RWF, sorties ${n(d.expenses)} RWF, ${profit >= 0 ? "bénéfice" : "perte"} ${n(Math.abs(profit))} RWF. Ouvrez le rapport pour en savoir plus.`,
      }[l],
    };
  },
  chat_expiring: (d, l) => {
    const title = s(d.title) || { en: "Untitled chat", rw: "Ikiganiro kitagira izina", fr: "Discussion sans titre" }[l];
    return {
      icon: "clock",
      title: { en: "A chat will be deleted soon", rw: "Ikiganiro kigiye gusibwa", fr: "Une discussion sera bientôt supprimée" }[l],
      body: {
        en: `"${title}" will be deleted in about 8 hours. Open it and press Save idea to keep it.`,
        rw: `"${title}" kizasibwa mu masaha nka 8. Mukifungure mukande "Save idea" kugira ngo kibikwe.`,
        fr: `« ${title} » sera supprimée dans environ 8 heures. Ouvrez-la et appuyez sur Save idea pour la garder.`,
      }[l],
    };
  },
  idea_ready: (d, l) => ({
    icon: "sparkles",
    title: { en: "Your idea workspace is ready", rw: "Ibice by'igitekerezo cyawe byarangiye", fr: "L'espace de votre idée est prêt" }[l],
    body: {
      en: `BizMind finished the market research, business plan, money plan, inventory and report for "${s(d.title)}".`,
      rw: `BizMind yarangije ubushakashatsi ku isoko, gahunda y'ubucuruzi, igenamigambi ry'amafaranga, ibikenewe na raporo bya "${s(d.title)}".`,
      fr: `BizMind a terminé l'étude de marché, le plan d'affaires, le plan financier, l'inventaire et le rapport pour « ${s(d.title)} ».`,
    }[l],
  }),
  idea_updated: (d, l) => {
    const part = SECTION[s(d.section)]?.[l] ?? s(d.section);
    return {
      icon: "sparkles",
      title: { en: `Updated: ${part}`, rw: `Byavuguruwe: ${part}`, fr: `Mis à jour : ${part}` }[l],
      body: {
        en: `The new version of the ${part} for "${s(d.title)}" is ready.`,
        rw: `Verisiyo nshya ya ${part} ya "${s(d.title)}" yarangiye.`,
        fr: `La nouvelle version du ${part} pour « ${s(d.title)} » est prête.`,
      }[l],
    };
  },
  staff_research_failed: (d, l) => ({
    icon: "alert",
    title: { en: "A research job failed", rw: "Akazi k'ubushakashatsi kanze", fr: "Une tâche de recherche a échoué" }[l],
    body: s(d.error) || { en: "Open Research to see what happened.", rw: "Fungura Research urebe icyabaye.", fr: "Ouvrez Recherche pour voir ce qui s'est passé." }[l],
  }),
  staff_ai_proposal: (_d, l) => ({
    icon: "sparkles",
    title: { en: "AI update waiting for review", rw: "Ivugurura rya AI ritegereje isuzuma", fr: "Mise à jour de l'IA à valider" }[l],
    body: {
      en: "The AI review proposed a change. Open AI Models & Prompts to approve or reject it.",
      rw: "Isuzuma rya AI ryasabye impinduka. Fungura AI Models & Prompts uyemeze cyangwa uyange.",
      fr: "La revue de l'IA propose un changement. Ouvrez AI Models & Prompts pour l'accepter ou le refuser.",
    }[l],
  }),
  payment_success: (d, l) => ({
    icon: "card",
    title: { en: "Payment received", rw: "Ubwishyu bwakiriwe", fr: "Paiement reçu" }[l],
    body: {
      en: `Thank you! Your ${s(d.plan)} plan is active until ${s(d.until)}.`,
      rw: `Murakoze! Ifatabuguzi rya ${s(d.plan)} rirakora kugeza ${s(d.until)}.`,
      fr: `Merci ! Votre forfait ${s(d.plan)} est actif jusqu'au ${s(d.until)}.`,
    }[l],
  }),
  payment_failed: (d, l) => ({
    icon: "alert",
    title: { en: "Payment didn't go through", rw: "Ubwishyu ntibwakunze", fr: "Le paiement n'a pas abouti" }[l],
    body: s(d.reason) || { en: "Please try again.", rw: "Mwongere mugerageze.", fr: "Veuillez réessayer." }[l],
  }),
  plan_ending: (d, l) => ({
    icon: "clock",
    title: { en: "Your plan ends soon", rw: "Ifatabuguzi ryanyu rigiye kurangira", fr: "Votre forfait se termine bientôt" }[l],
    body: {
      en: `Your ${s(d.plan)} plan ends on ${s(d.until)}. Renew to keep your limits.`,
      rw: `Ifatabuguzi rya ${s(d.plan)} rizarangira ${s(d.until)}. Mwongere murishyure kugira ngo mukomeze.`,
      fr: `Votre forfait ${s(d.plan)} se termine le ${s(d.until)}. Renouvelez-le pour garder vos limites.`,
    }[l],
  }),
};

/** Admin messages: their own text, in the reader's language when given, else any language written. */
function pick(v: unknown, l: UiLang): string {
  if (typeof v === "string") return v;
  const o = (v ?? {}) as Record<string, unknown>;
  return s(o[l]) || s(o.en) || s(o.rw) || s(o.fr);
}

export function renderNotification(n: { type: string; data: unknown }, language: string | null | undefined): RenderedNotification {
  const l = toUiLang(language);
  const d = (n.data ?? {}) as Data;
  if (n.type === "broadcast") return { icon: "megaphone", title: pick(d.title, l), body: pick(d.body, l) };
  const t = T[n.type];
  if (t) return t(d, l);
  return { icon: "alert", title: s(d.title) || "BizMind AI", body: s(d.body) };
}

/** "Notifications" and other words around the bell, in the user's language. */
export const NOTIFICATION_UI: Record<UiLang, Record<
  "title" | "empty" | "markAll" | "seeAll" | "all" | "unread" | "deleteRead" | "delete" | "loadMore" | "emptyUnread", string>> = {
  en: { title: "Notifications", empty: "No notifications yet.", emptyUnread: "You're all caught up.", markAll: "Mark all as read", seeAll: "See all",
        all: "All", unread: "Unread", deleteRead: "Delete read", delete: "Delete", loadMore: "Load more" },
  rw: { title: "Imenyesha", empty: "Nta menyesha rihari.", emptyUnread: "Nta menyesha mutarasoma.", markAll: "Byose byasomwe", seeAll: "Reba byose",
        all: "Byose", unread: "Bitarasomwa", deleteRead: "Siba ibyasomwe", delete: "Siba", loadMore: "Reba ibindi" },
  fr: { title: "Notifications", empty: "Aucune notification pour l'instant.", emptyUnread: "Vous avez tout lu.", markAll: "Tout marquer comme lu", seeAll: "Tout voir",
        all: "Toutes", unread: "Non lues", deleteRead: "Supprimer les lues", delete: "Supprimer", loadMore: "Voir plus" },
};

/** "5 min ago" in the user's language (Kinyarwanda isn't in every browser's Intl data). */
export function timeAgo(iso: string, language: string | null | undefined, now = Date.now()): string {
  const l = toUiLang(language);
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  const min = Math.floor(sec / 60), h = Math.floor(min / 60), d = Math.floor(h / 24);
  if (l === "rw") {
    if (min < 1) return "nonaha";
    if (min < 60) return `hashize iminota ${min}`;
    if (h < 24) return h === 1 ? "hashize isaha 1" : `hashize amasaha ${h}`;
    if (d < 30) return d === 1 ? "ejo" : `hashize iminsi ${d}`;
    return new Date(iso).toLocaleDateString("en-GB");
  }
  const rtf = new Intl.RelativeTimeFormat(l, { numeric: "auto" });
  if (min < 1) return l === "fr" ? "à l'instant" : "just now";
  if (min < 60) return rtf.format(-min, "minute");
  if (h < 24) return rtf.format(-h, "hour");
  if (d < 30) return rtf.format(-d, "day");
  return new Date(iso).toLocaleDateString(l === "fr" ? "fr-FR" : "en-GB");
}
