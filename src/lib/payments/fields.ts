// The settings each network needs, for the Admin → Payments form. No secrets here.

export type ConfigurableProvider = "MTN_MOMO" | "AIRTEL_MONEY";

type Field = { key: string; label: string; help?: string; env: string };

export const PROVIDER_FIELDS: Record<ConfigurableProvider, { config: Field[]; secrets: Field[] }> = {
  MTN_MOMO: {
    config: [
      { key: "base_url", label: "API address", env: "MTN_MOMO_BASE_URL", help: "Filled in for you from Sandbox / Live" },
      { key: "target_env", label: "Target environment", env: "MTN_MOMO_TARGET_ENV", help: "sandbox, or mtnrwanda when live" },
      { key: "currency", label: "Currency", env: "", help: "EUR in the MTN sandbox, RWF when live" },
    ],
    secrets: [
      { key: "subscription_key", label: "Subscription key (Collection)", env: "MTN_MOMO_SUBSCRIPTION_KEY", help: "Primary key of your Collection product" },
      { key: "api_user", label: "API user", env: "MTN_MOMO_API_USER", help: "A UUID" },
      { key: "api_key", label: "API key", env: "MTN_MOMO_API_KEY" },
    ],
  },
  AIRTEL_MONEY: {
    config: [
      { key: "base_url", label: "API address", env: "AIRTEL_MONEY_BASE_URL", help: "Filled in for you from Sandbox / Live" },
      { key: "country", label: "Country", env: "", help: "RW" },
      { key: "currency", label: "Currency", env: "", help: "RWF" },
    ],
    secrets: [
      { key: "client_id", label: "Client ID", env: "AIRTEL_MONEY_CLIENT_ID" },
      { key: "client_secret", label: "Client secret", env: "AIRTEL_MONEY_CLIENT_SECRET" },
    ],
  },
};

export const PROVIDER_DEFAULTS: Record<ConfigurableProvider, Record<"sandbox" | "live", Record<string, string>>> = {
  MTN_MOMO: {
    sandbox: { base_url: "https://ericssondeveloperapi.azure-api.net", target_env: "sandbox", currency: "EUR" },
    live: { base_url: "https://proxy.momoapi.mtn.com", target_env: "mtnrwanda", currency: "RWF" },
  },
  AIRTEL_MONEY: {
    sandbox: { base_url: "https://openapiuat.airtel.africa", country: "RW", currency: "RWF" },
    live: { base_url: "https://openapi.airtel.africa", country: "RW", currency: "RWF" },
  },
};
