// Rwanda mobile numbers: 07X XXX XXXX → 2507XXXXXXXX.
// MTN: 078, 079 · Airtel: 072, 073

export type Network = "MTN_MOMO" | "AIRTEL_MONEY";

const PREFIXES: Record<Network, string[]> = {
  MTN_MOMO: ["78", "79"],
  AIRTEL_MONEY: ["72", "73"],
};

export const NETWORK_LABEL: Record<Network, string> = {
  MTN_MOMO: "MTN",
  AIRTEL_MONEY: "Airtel",
};

/** "0781 234 567", "+250781234567", "781234567" → "250781234567", or null if it isn't a Rwandan mobile number. */
export function normalizeRwandaPhone(input: string): string | null {
  let d = input.replace(/[^\d]/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("250")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return /^7\d{8}$/.test(d) ? `250${d}` : null;
}

export function networkOf(msisdn: string): Network | null {
  const two = msisdn.replace(/^250/, "").slice(0, 2);
  for (const [net, list] of Object.entries(PREFIXES) as [Network, string[]][]) {
    if (list.includes(two)) return net;
  }
  return null;
}

/** Checks a number for a network; returns the 2507… form or a message for the user. */
export function validatePhoneFor(network: Network, input: string): { ok: true; msisdn: string } | { ok: false; error: string } {
  const msisdn = normalizeRwandaPhone(input);
  if (!msisdn) return { ok: false, error: "Enter a Rwandan mobile number, e.g. 078 123 4567" };
  const actual = networkOf(msisdn);
  if (actual !== network) {
    const wanted = PREFIXES[network].map((p) => `0${p}`).join(" or ");
    return { ok: false, error: `${NETWORK_LABEL[network]} numbers start with ${wanted}. ${actual ? `This looks like an ${NETWORK_LABEL[actual]} number.` : ""}`.trim() };
  }
  return { ok: true, msisdn };
}

/** "+250 78• ••• 567" for lists and receipts. */
export function maskPhone(msisdn: string | null | undefined): string {
  if (!msisdn) return "—";
  const d = msisdn.replace(/[^\d]/g, "");
  if (d.length < 6) return "••••";
  const local = d.replace(/^250/, "");
  return `+250 ${local.slice(0, 2)}• ••• ${local.slice(-3)}`;
}
