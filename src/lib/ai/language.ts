/**
 * Languages BizMind works in. Codes match profiles.language ("en", "rw", "fr"), plus Swahili.
 * Detection is a quick word-based guess (no AI call): it only needs to be good enough to
 * remind the model which language to answer in. The model itself understands any language.
 */
export type LangCode = "rw" | "en" | "fr" | "sw";
export type UiLang = "rw" | "en" | "fr";

export const LANGUAGE_NAMES: Record<LangCode, string> = {
  rw: "Kinyarwanda",
  en: "English",
  fr: "French",
  sw: "Swahili",
};

/** Labels in their own language, for buttons and settings. */
export const LANGUAGE_LABELS: Record<UiLang, string> = {
  rw: "Kinyarwanda",
  en: "English",
  fr: "Français",
};

export const UI_LANGS: UiLang[] = ["rw", "en", "fr"];

export function toUiLang(code: string | null | undefined): UiLang {
  return code === "rw" || code === "fr" ? code : "en";
}

// Common words that are frequent in one language and rare in the others
const WORDS: Record<LangCode, string[]> = {
  rw: [
    "muraho", "mwaramutse", "mwiriwe", "amakuru", "murakoze", "ndashaka", "nshaka", "mfite", "ndi", "nde",
    "ubucuruzi", "umushinga", "amafaranga", "igishoro", "inyungu", "isoko", "abakiriya", "gukora", "gutangira",
    "kugurisha", "kugura", "gute", "ese", "iki", "ibihe", "ibiki", "uko", "cyangwa", "kandi", "ariko", "nka",
    "ngo", "kuko", "rero", "yego", "oya", "cyane", "neza", "buri", "ubu", "none", "nawe", "njye", "wowe",
    "mumbwire", "mbwira", "mungire", "mungira", "inama", "amahirwe", "akazi", "ishuri", "imari", "ubuhinzi",
    "inka", "ihene", "inkoko", "ibirayi", "ibishyimbo", "umujyi", "akarere", "umurenge", "ni", "na",
    "mu", "ku", "ko", "byo", "bya", "cya", "rya", "rwa", "twa", "wa", "ya", "za",
  ],
  fr: [
    "bonjour", "bonsoir", "merci", "je", "j'ai", "tu", "vous", "nous", "est", "sont", "une", "des", "les",
    "le", "la", "du", "pour", "avec", "dans", "sur", "pas", "mais", "comment", "quel", "quelle", "quels",
    "pourquoi", "combien", "entreprise", "affaires", "argent", "vendre", "acheter", "commencer", "veux",
    "voudrais", "peux", "pouvez", "faire", "très", "aussi", "c'est", "qu'est-ce", "mon", "ma", "mes", "votre",
  ],
  sw: [
    "habari", "asante", "nataka", "ninataka", "biashara", "pesa", "jinsi", "gani", "kwa", "sana", "ndiyo",
    "hapana", "mimi", "wewe", "kuanza", "kuuza", "kununua", "faida", "mtaji", "soko", "wateja", "tafadhali",
    "naomba", "kufanya", "nini", "vipi", "lakini", "pia", "hii", "hiyo", "kama",
  ],
  en: [
    "hello", "hi", "thanks", "thank", "i", "i'm", "my", "you", "your", "the", "is", "are", "and", "but",
    "for", "with", "what", "how", "why", "which", "want", "need", "business", "money", "start", "sell", "buy",
    "can", "could", "would", "should", "please", "help", "idea", "this", "that", "do", "does", "have",
    "a", "an", "of", "to", "in", "on", "at", "it", "from", "if", "will", "be", "much", "many", "make", "give",
    "tell", "show", "plan", "forecast", "cost", "costs", "sales", "profit", "price", "rent", "month", "day",
    "week", "year", "per", "each", "about", "good", "small", "where", "when", "who", "me", "we", "they", "or",
  ],
};

// Spelling patterns typical of Kinyarwanda words
const RW_PATTERNS = /\b\w*(?:rw|cy|shy|nyu|bw|mbw|njy|byo|bya)\w*\b/g;

export type Detected = { lang: LangCode; confident: boolean; mixed: boolean };

export function detectLanguage(text: string): Detected {
  const words = text.toLowerCase().normalize("NFC").match(/[a-zà-ÿ']+/g) ?? [];
  const scores: Record<LangCode, number> = { rw: 0, en: 0, fr: 0, sw: 0 };
  if (!words.length) return { lang: "en", confident: false, mixed: false };

  const sets = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, new Set(v)])) as Record<LangCode, Set<string>>;
  for (const w of words) {
    for (const l of Object.keys(sets) as LangCode[]) if (sets[l].has(w)) scores[l] += 1;
  }
  // Accented letters → French; Kinyarwanda spelling patterns → Kinyarwanda (a light nudge only)
  if (/[éèêàçùâîôû]/.test(text.toLowerCase())) scores.fr += 1.5;
  // (the currency "RWF" / "FRW" is used in every language, so it doesn't count)
  const rwLike = (text.toLowerCase().match(RW_PATTERNS) ?? []).filter((w) => w !== "rwf" && w !== "frw");
  scores.rw += Math.min(2, rwLike.length * 0.3);

  const ranked = (Object.keys(scores) as LangCode[]).sort((a, b) => scores[b] - scores[a]);
  const [top, second] = ranked;
  const best = scores[top];
  const confident = best >= 2 && best >= scores[second] * 1.5;
  const mixed = scores[second] >= 2 && scores[second] >= best * 0.4;
  return { lang: best > 0 ? top : "en", confident: confident || (best >= 1 && words.length <= 3 && scores[second] === 0), mixed };
}

/**
 * The per-message reminder put into the advisor prompt ({{language_hint}}).
 * `preferred` is the user's language from Settings, used when the message doesn't tell.
 */
export function languageHint(message: string, preferred: string | null | undefined): string {
  const pref = LANGUAGE_NAMES[toUiLang(preferred)];
  const d = detectLanguage(message);
  if (d.confident) {
    const name = LANGUAGE_NAMES[d.lang];
    return `- This message appears to be in ${name}${d.mixed ? " (mixed with another language)" : ""}: answer in ${name}. ` +
      `The user's preferred language is ${pref}.`;
  }
  return `- The language of this message is unclear. Answer in the language of the conversation so far; ` +
    `if there is none yet, answer in the user's preferred language: ${pref}.`;
}
