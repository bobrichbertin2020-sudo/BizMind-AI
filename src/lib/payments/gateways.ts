// Server-only: talks to MTN MoMo and Airtel Money.
// Each network implements the same three calls, so adding one doesn't touch the rest.
//
// MTN MoMo Collection API (momodeveloper.mtn.com):
//   POST {base}/collection/token/                       Basic apiUser:apiKey → access_token
//   POST {base}/collection/v1_0/requesttopay            X-Reference-Id = our payment id → 202
//   GET  {base}/collection/v1_0/requesttopay/{ref}      → { status: PENDING|SUCCESSFUL|FAILED, amount, reason, financialTransactionId }
//   Live Rwanda: base https://proxy.momoapi.mtn.com, target env "mtnrwanda", currency RWF.
//   Sandbox: base https://ericssondeveloperapi.azure-api.net (the old sandbox.momodeveloper.mtn.com
//   host refuses current portal keys), target env "sandbox", currency EUR.
//
// Airtel Money Open API (developers.airtel.africa):
//   POST {base}/auth/oauth2/token                        client_credentials → access_token
//   POST {base}/merchant/v1/payments/                    transaction.id = our payment id
//   GET  {base}/standard/v1/payments/{id}                → data.transaction.status: TS (paid) | TF (failed) | TIP/TA (waiting)
//   Live: https://openapi.airtel.africa · Sandbox (UAT): https://openapiuat.airtel.africa

export type ProviderId = "MTN_MOMO" | "AIRTEL_MONEY" | "TEST";

export type ProviderSettings = {
  provider: ProviderId;
  environment: "sandbox" | "live";
  config: Record<string, string>;
  secrets: Record<string, string>;
};

export type PaymentRequest = {
  paymentId: string;          // also our reference at the network
  amount: number;             // whole RWF (or EUR in MTN sandbox)
  currency: string;
  msisdn: string;             // 2507XXXXXXXX
  description: string;
  callbackUrl?: string;
};

export type GatewayStatus =
  | { status: "PENDING" }
  | { status: "SUCCESSFUL"; amount: number | null; currency: string | null; financialId: string | null }
  | { status: "FAILED"; reason: string };

export interface Gateway {
  /** Sends the payment prompt to the user's phone. Returns the network's reference. */
  requestPayment(req: PaymentRequest): Promise<{ providerReference: string }>;
  checkStatus(providerReference: string, payment: { metadata: unknown }): Promise<GatewayStatus>;
  testConnection(): Promise<string>;
}

export class GatewayError extends Error {
  constructor(message: string, public readonly userMessage: string) { super(message); }
}

const TIMEOUT_MS = 20_000;

/** MTN's firewall rejects some symbols (e.g. brackets) in payment messages: keep letters, digits and spaces. */
export function safeMessage(text: string, max: number): string {
  return text.normalize("NFKD").replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || "BizMind AI";
}

async function call(url: string, init: RequestInit): Promise<{ status: number; text: string; json: unknown }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: res.status, text, json };
}

const need = (s: ProviderSettings, keys: string[], label: string) => {
  const missing = keys.filter((k) => !s.secrets[k]?.trim() && !s.config[k]?.trim());
  if (missing.length) {
    throw new GatewayError(`${label} is missing: ${missing.join(", ")}`, `${label} payments aren't set up yet. Please try another network or come back later.`);
  }
};

// Small in-memory token cache per server instance
const tokens = new Map<string, { token: string; until: number }>();

// ------------------------------------------------------------------
// MTN MoMo
// ------------------------------------------------------------------
function mtn(s: ProviderSettings): Gateway {
  const MTN_SANDBOX = "https://ericssondeveloperapi.azure-api.net";
  let base = (s.config.base_url || MTN_SANDBOX).trim().replace(/\/+$/, "");
  // The retired sandbox host answers 401 to every current portal key: always use the new one.
  if (/sandbox\.momodeveloper\.mtn\.com/i.test(base)) base = MTN_SANDBOX;
  const targetEnv = s.config.target_env || (s.environment === "live" ? "mtnrwanda" : "sandbox");
  const subKey = () => s.secrets.subscription_key ?? "";

  async function token(): Promise<string> {
    need(s, ["subscription_key", "api_user", "api_key"], "MTN MoMo");
    const cacheKey = `mtn:${base}:${s.secrets.api_user}`;
    const hit = tokens.get(cacheKey);
    if (hit && hit.until > Date.now()) return hit.token;
    const r = await call(`${base}/collection/token/`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${s.secrets.api_user}:${s.secrets.api_key}`).toString("base64")}`,
        "Ocp-Apim-Subscription-Key": subKey(),
      },
    });
    const j = r.json as { access_token?: string; expires_in?: number } | null;
    if (r.status !== 200 || !j?.access_token) {
      throw new GatewayError(`MTN token failed (${r.status}): ${r.text.slice(0, 200)}`, "MTN MoMo is not reachable right now. Please try again in a few minutes.");
    }
    tokens.set(cacheKey, { token: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 60) * 1000 });
    return j.access_token;
  }

  const headers = async () => ({
    Authorization: `Bearer ${await token()}`,
    "X-Target-Environment": targetEnv,
    "Ocp-Apim-Subscription-Key": subKey(),
  });

  return {
    async requestPayment(req) {
      const r = await call(`${base}/collection/v1_0/requesttopay`, {
        method: "POST",
        headers: {
          ...(await headers()),
          "X-Reference-Id": req.paymentId,
          "Content-Type": "application/json",
          ...(req.callbackUrl?.startsWith("https://") ? { "X-Callback-Url": req.callbackUrl } : {}),
        },
        body: JSON.stringify({
          amount: String(Math.round(req.amount)),
          currency: req.currency,
          externalId: req.paymentId,
          payer: { partyIdType: "MSISDN", partyId: req.msisdn },
          payerMessage: safeMessage(req.description, 160),
          payeeNote: safeMessage(req.description, 160),
        }),
      });
      if (r.status !== 202) {
        throw new GatewayError(`MTN requesttopay failed (${r.status}): ${r.text.slice(0, 300)}`,
          r.status === 400 || r.status === 409
            ? "MTN MoMo couldn't send the payment prompt. Check the number and try again."
            : "MTN MoMo couldn't start the payment right now. Please try again in a few minutes.");
      }
      return { providerReference: req.paymentId };
    },

    async checkStatus(ref) {
      const r = await call(`${base}/collection/v1_0/requesttopay/${encodeURIComponent(ref)}`, { headers: await headers() });
      if (r.status === 404) return { status: "PENDING" }; // not visible yet
      const j = r.json as { status?: string; amount?: string; currency?: string; reason?: string | { code?: string; message?: string }; financialTransactionId?: string } | null;
      if (r.status !== 200 || !j) throw new Error(`MTN status failed (${r.status}): ${r.text.slice(0, 200)}`);
      if (j.status === "SUCCESSFUL") {
        return { status: "SUCCESSFUL", amount: j.amount != null ? Number(j.amount) : null, currency: j.currency ?? null, financialId: j.financialTransactionId ?? null };
      }
      if (j.status === "FAILED" || j.status === "REJECTED" || j.status === "TIMEOUT") {
        const reason = typeof j.reason === "string" ? j.reason : j.reason?.code ?? j.reason?.message ?? j.status;
        return { status: "FAILED", reason: friendlyReason(reason) };
      }
      return { status: "PENDING" };
    },

    async testConnection() {
      const r = await call(`${base}/collection/v1_0/account/balance`, { headers: await headers() });
      if (r.status === 200) {
        const j = r.json as { availableBalance?: string; currency?: string } | null;
        return `Connected to MTN MoMo (${targetEnv}). Collection balance: ${j?.availableBalance ?? "?"} ${j?.currency ?? ""}`.trim();
      }
      // Some accounts can't read the balance; a working token is still a good sign
      return `MTN MoMo accepted the keys (${targetEnv}), but the balance check answered ${r.status}.`;
    },
  };
}

// ------------------------------------------------------------------
// Airtel Money
// ------------------------------------------------------------------
function airtel(s: ProviderSettings): Gateway {
  const base = (s.config.base_url || "https://openapiuat.airtel.africa").replace(/\/+$/, "");
  const country = s.config.country || "RW";
  const currency = s.config.currency || "RWF";

  async function token(): Promise<string> {
    need(s, ["client_id", "client_secret"], "Airtel Money");
    const cacheKey = `airtel:${base}:${s.secrets.client_id}`;
    const hit = tokens.get(cacheKey);
    if (hit && hit.until > Date.now()) return hit.token;
    const r = await call(`${base}/auth/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "*/*" },
      body: JSON.stringify({ client_id: s.secrets.client_id, client_secret: s.secrets.client_secret, grant_type: "client_credentials" }),
    });
    const j = r.json as { access_token?: string; expires_in?: number | string } | null;
    if (r.status !== 200 || !j?.access_token) {
      throw new GatewayError(`Airtel token failed (${r.status}): ${r.text.slice(0, 200)}`, "Airtel Money is not reachable right now. Please try again in a few minutes.");
    }
    tokens.set(cacheKey, { token: j.access_token, until: Date.now() + Math.max(60, Number(j.expires_in ?? 180) - 30) * 1000 });
    return j.access_token;
  }

  const headers = async () => ({
    Authorization: `Bearer ${await token()}`,
    "X-Country": country,
    "X-Currency": currency,
    Accept: "*/*",
  });

  return {
    async requestPayment(req) {
      const r = await call(`${base}/merchant/v1/payments/`, {
        method: "POST",
        headers: { ...(await headers()), "Content-Type": "application/json" },
        body: JSON.stringify({
          reference: safeMessage(req.description, 60),
          subscriber: { country, currency, msisdn: req.msisdn.replace(/^250/, "") },
          transaction: { amount: Math.round(req.amount), country, currency, id: req.paymentId },
        }),
      });
      const j = r.json as { status?: { success?: boolean; message?: string; response_code?: string } } | null;
      if (r.status !== 200 || j?.status?.success === false) {
        throw new GatewayError(`Airtel payment failed (${r.status}): ${r.text.slice(0, 300)}`,
          "Airtel Money couldn't send the payment prompt. Check the number and try again.");
      }
      return { providerReference: req.paymentId };
    },

    async checkStatus(ref) {
      const r = await call(`${base}/standard/v1/payments/${encodeURIComponent(ref)}`, { headers: await headers() });
      const j = r.json as { data?: { transaction?: { status?: string; message?: string; airtel_money_id?: string } } } | null;
      if (r.status === 404) return { status: "PENDING" };
      if (r.status !== 200 || !j) throw new Error(`Airtel status failed (${r.status}): ${r.text.slice(0, 200)}`);
      const t = j.data?.transaction;
      if (t?.status === "TS") return { status: "SUCCESSFUL", amount: null, currency: null, financialId: t.airtel_money_id ?? null };
      if (t?.status === "TF") return { status: "FAILED", reason: friendlyReason(t.message ?? "Payment failed") };
      return { status: "PENDING" };
    },

    async testConnection() {
      await token();
      return `Connected to Airtel Money (${s.environment === "live" ? "live" : "sandbox"}, ${country}/${currency}).`;
    },
  };
}

// ------------------------------------------------------------------
// Test payments: no network. The waiting screen shows Approve / Decline buttons.
// ------------------------------------------------------------------
function testGateway(): Gateway {
  return {
    async requestPayment(req) { return { providerReference: `test-${req.paymentId}` }; },
    async checkStatus(_ref, payment) {
      const outcome = (payment.metadata as { test_outcome?: string } | null)?.test_outcome;
      if (outcome === "approve") return { status: "SUCCESSFUL", amount: null, currency: null, financialId: `TEST-${Date.now()}` };
      if (outcome === "decline") return { status: "FAILED", reason: "You declined the payment." };
      return { status: "PENDING" };
    },
    async testConnection() { return "Test payments need no connection."; },
  };
}

export function gatewayFor(s: ProviderSettings): Gateway {
  if (s.provider === "MTN_MOMO") return mtn(s);
  if (s.provider === "AIRTEL_MONEY") return airtel(s);
  return testGateway();
}

/** Network failure codes → words a user understands. */
export function friendlyReason(raw: string): string {
  const r = raw.toUpperCase();
  if (r.includes("NOT_ENOUGH") || r.includes("INSUFFICIENT") || r.includes("BALANCE")) return "There wasn't enough money on the mobile money account.";
  if (r.includes("REJECT") || r.includes("DECLIN") || r.includes("CANCEL")) return "The payment was declined on the phone.";
  if (r.includes("EXPIRED") || r.includes("TIMEOUT") || r.includes("TIME_OUT")) return "The payment prompt expired before it was confirmed.";
  if (r.includes("PAYER_NOT_FOUND") || r.includes("NOT_FOUND") || r.includes("INVALID")) return "That number isn't registered for mobile money.";
  if (r.includes("LIMIT")) return "The payment is over the account's transaction limit.";
  if (r.includes("PIN")) return "The PIN entered was wrong.";
  return raw.length < 120 ? raw : "The payment didn't go through.";
}
