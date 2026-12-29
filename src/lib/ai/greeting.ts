import { toUiLang, type UiLang } from "@/lib/ai/language";

type Focus = { businessName?: string; ideaTitle?: string };

/**
 * Greeting shown as the assistant's first message in a new chat, in the user's
 * preferred language (Settings → Preferred language). BizMind then answers in
 * whatever language the user writes in.
 */
export function buildGreeting(fullName: string | null, focus?: Focus, language?: string | null): string {
  const first = fullName?.trim().split(/\s+/)[0];
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Africa/Kigali" }).format(new Date())
  );
  const part = hour < 12 ? 0 : hour < 17 ? 1 : 2; // morning, afternoon, evening
  return GREETINGS[toUiLang(language)](first || null, part, focus ?? {});
}

const GREETINGS: Record<UiLang, (name: string | null, part: 0 | 1 | 2, focus: Focus) => string> = {
  en: (name, part, focus) => {
    const n = name ? `, ${name}` : "";
    const time = ["Good morning", "Good afternoon", "Good evening"][part];
    if (focus.businessName) {
      return `${time}${n}! 👋 Let's talk about **${focus.businessName}**.\n\nI can see your recent sales, expenses, stock and team. What would you like help with today — growing sales, cutting costs, managing stock, or something else?`;
    }
    if (focus.ideaTitle) {
      return `${time}${n}! 👋 Let's keep working on your idea **${focus.ideaTitle}**.\n\nWould you like to build a step-by-step launch plan, check the costs again, or figure out how to find your first customers?`;
    }
    return `Muraho${n}! 👋 ${time} — I'm **BizMind**, your business advisor, created by **BERTIN.H**.\n\nHow can I help you today? I can help you **find a business idea** that fits your budget and skills, check if an idea will make money, or help you **run a business** you already have.`;
  },

  rw: (name, part, focus) => {
    const n = name ? ` ${name}` : "";
    const time = part === 0 ? "Mwaramutse" : "Mwiriwe";
    if (focus.businessName) {
      return `${time}${n}! 👋 Reka tuganire kuri **${focus.businessName}**.\n\nNdabona ibyo mwagurishije vuba, amafaranga mwakoresheje, ibicuruzwa mufite n'abakozi banyu. Mwifuza ko mbafasha iki uyu munsi — kongera ibyo mugurisha, kugabanya amafaranga mukoresha, gucunga ibicuruzwa, cyangwa ikindi?`;
    }
    if (focus.ideaTitle) {
      return `${time}${n}! 👋 Reka dukomeze gukora ku gitekerezo cyanyu **${focus.ideaTitle}**.\n\nMwifuza ko dukora gahunda yo gutangira intambwe ku yindi, tukongera kureba amafaranga bizasaba, cyangwa tukareba uko mwabona abakiriya ba mbere?`;
    }
    return `${time}${n}! 👋 Ndi **BizMind**, umujyanama wanyu mu bucuruzi, nakozwe na **BERTIN.H**.\n\nNabafasha iki uyu munsi? Nshobora kubafasha **kubona igitekerezo cy'ubucuruzi** gihuye n'amafaranga mufite n'ubumenyi bwanyu, kureba niba igitekerezo kizunguka, cyangwa kubafasha **gucunga ubucuruzi** musanzwe mufite.`;
  },

  fr: (name, part, focus) => {
    const n = name ? ` ${name}` : "";
    const time = part === 2 ? "Bonsoir" : "Bonjour";
    if (focus.businessName) {
      return `${time}${n} ! 👋 Parlons de **${focus.businessName}**.\n\nJe vois vos ventes récentes, vos dépenses, votre stock et votre équipe. Sur quoi voulez-vous de l'aide aujourd'hui : augmenter les ventes, réduire les coûts, gérer le stock, ou autre chose ?`;
    }
    if (focus.ideaTitle) {
      return `${time}${n} ! 👋 Continuons à travailler sur votre idée **${focus.ideaTitle}**.\n\nVoulez-vous préparer un plan de lancement étape par étape, revoir les coûts, ou trouver comment obtenir vos premiers clients ?`;
    }
    return `${time}${n} ! 👋 Je suis **BizMind**, votre conseiller en affaires, créé par **BERTIN.H**.\n\nComment puis-je vous aider aujourd'hui ? Je peux vous aider à **trouver une idée d'entreprise** adaptée à votre budget et à vos compétences, vérifier si une idée sera rentable, ou vous aider à **gérer une entreprise** que vous avez déjà.`;
  },
};
