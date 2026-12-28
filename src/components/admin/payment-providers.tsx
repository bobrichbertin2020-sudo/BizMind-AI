import { CheckCircle2, KeyRound, ShieldAlert, Smartphone, FlaskConical } from "lucide-react";
import { ActionForm, NativeSelect, SubmitButton } from "@/components/admin/action-form";
import { savePaymentProvider, testPaymentProvider } from "@/app/admin/payment-actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PROVIDER_FIELDS, type ConfigurableProvider } from "@/lib/payments/fields";
import { formatRelativeTime } from "@/lib/utils";

export type ProviderCardRow = {
  provider: string; display_name: string; enabled: boolean; environment: string;
  receiving_number: string | null; receiving_name: string | null;
  config: Record<string, string>; secrets_hint: Record<string, string>; secrets_updated_at: string | null; updated_at: string;
};

const ICON = { MTN_MOMO: Smartphone, AIRTEL_MONEY: Smartphone, TEST: FlaskConical } as const;

export function PaymentProviders({ rows, keyConfigured, callbackUrls, envKeys }: {
  rows: ProviderCardRow[];
  keyConfigured: boolean;
  callbackUrls: Record<string, string>;
  /** Which key fields are set in Vercel / .env instead of here (names only, never values) */
  envKeys: Record<string, string[]>;
}) {
  return (
    <div className="space-y-4">
      <Alert>
        <AlertDescription className="space-y-1 text-sm">
          <p>
            <strong>Where the money goes:</strong> MTN and Airtel pay into the merchant account that owns the keys saved here.
            To receive payments in a different account, paste that account&apos;s keys and save. It takes effect immediately.
          </p>
          <p className="text-xs text-muted-foreground">
            Keys are encrypted before they&apos;re stored and are never shown again, only their last 4 characters.
          </p>
        </AlertDescription>
      </Alert>

      {!keyConfigured && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertDescription className="text-sm">
            <strong>PAYMENT_SECRETS_KEY</strong> isn&apos;t set on this server, so keys can&apos;t be saved here yet.
            Add it in Vercel → Settings → Environment Variables (the same value as in <code>.env.local</code>), then redeploy.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {rows.map((row) => {
          const Icon = ICON[row.provider as keyof typeof ICON] ?? Smartphone;
          const fields = row.provider === "TEST" ? null : PROVIDER_FIELDS[row.provider as ConfigurableProvider];
          const fromEnv = envKeys[row.provider] ?? [];
          return (
            <Card key={row.provider} className={row.provider === "TEST" ? "lg:col-span-2" : ""}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Icon className="h-4 w-4 text-brand-600" />
                  <CardTitle className="text-base">{row.display_name}</CardTitle>
                  <Badge variant={row.enabled ? "success" : "secondary"} className="ml-auto">{row.enabled ? "On" : "Off"}</Badge>
                  {row.provider !== "TEST" && (
                    <Badge variant={row.environment === "live" ? "default" : "outline"}>{row.environment === "live" ? "Live" : "Sandbox"}</Badge>
                  )}
                </div>
                <CardDescription className="text-xs">
                  {row.provider === "TEST"
                    ? "Simulates the phone prompt so the whole subscribe flow can be tested without real money. Only staff accounts see it, and the waiting screen shows Approve / Decline buttons."
                    : `Last changed ${formatRelativeTime(row.updated_at)}${row.secrets_updated_at ? ` · keys saved ${formatRelativeTime(row.secrets_updated_at)}` : " · no keys saved here yet"}`}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ActionForm action={savePaymentProvider} className="space-y-4">
                  <input type="hidden" name="provider" value={row.provider} />
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex min-h-10 items-center gap-2 text-sm">
                      <input type="checkbox" name="enabled" defaultChecked={row.enabled} className="h-4 w-4" />
                      {row.provider === "TEST" ? "Allow test payments (staff only)" : "Accept payments with this network"}
                    </label>
                    {row.provider !== "TEST" && (
                      <div className="flex items-center gap-2">
                        <Label htmlFor={`${row.provider}-env`} className="text-sm">Mode</Label>
                        <NativeSelect id={`${row.provider}-env`} name="environment" defaultValue={row.environment}>
                          <option value="sandbox">Sandbox (testing)</option>
                          <option value="live">Live (real money)</option>
                        </NativeSelect>
                      </div>
                    )}
                  </div>

                  {fields && (
                    <>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor={`${row.provider}-rn`}>Receiving merchant number</Label>
                          <Input id={`${row.provider}-rn`} name="receiving_number" defaultValue={row.receiving_number ?? ""} placeholder="e.g. 078 123 4567 or merchant code" inputMode="tel" />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor={`${row.provider}-rname`}>Account name</Label>
                          <Input id={`${row.provider}-rname`} name="receiving_name" defaultValue={row.receiving_name ?? ""} placeholder="Name registered with the network" />
                        </div>
                      </div>
                      <p className="-mt-1 text-xs text-muted-foreground">For your reference: the money goes to the account that owns the keys below.</p>

                      <div className="space-y-3 rounded-md border p-3">
                        <p className="flex items-center gap-1.5 text-sm font-medium"><KeyRound className="h-4 w-4" /> Keys</p>
                        {fields.secrets.map((f) => {
                          const hint = row.secrets_hint[f.key];
                          return (
                            <div key={f.key} className="space-y-1.5">
                              <Label htmlFor={`${row.provider}-${f.key}`}>{f.label}</Label>
                              <Input id={`${row.provider}-${f.key}`} name={f.key} type="password" autoComplete="off" spellCheck={false}
                                placeholder={hint ? `Saved (${hint}): leave empty to keep` : fromEnv.includes(f.key) ? "Set in Vercel / .env: leave empty to use it" : "Not set"} />
                              {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
                            </div>
                          );
                        })}
                        {Object.keys(row.secrets_hint).length > 0 && (
                          <label className="flex min-h-9 items-center gap-2 text-xs text-muted-foreground">
                            <input type="checkbox" name="clear_secrets" className="h-4 w-4" /> Remove all saved keys for this network
                          </label>
                        )}
                      </div>

                      <details className="rounded-md border p-3">
                        <summary className="cursor-pointer py-1 text-sm font-medium">Advanced settings</summary>
                        <div className="mt-3 grid gap-3 sm:grid-cols-3">
                          {fields.config.map((f) => (
                            <div key={f.key} className="space-y-1.5">
                              <Label htmlFor={`${row.provider}-${f.key}`} className="text-xs">{f.label}</Label>
                              <Input id={`${row.provider}-${f.key}`} name={f.key} defaultValue={row.config[f.key] ?? ""} className="font-mono text-xs" />
                              {f.help && <p className="text-[11px] text-muted-foreground">{f.help}</p>}
                            </div>
                          ))}
                        </div>
                        <div className="mt-3 space-y-1 text-xs">
                          <p className="font-medium">Notification (callback) address: register it with {row.provider === "MTN_MOMO" ? "MTN" : "Airtel"}:</p>
                          <code className="block break-all rounded bg-muted px-2 py-1.5">{callbackUrls[row.provider]}</code>
                        </div>
                      </details>
                    </>
                  )}

                  <SubmitButton size="sm">Save</SubmitButton>
                </ActionForm>

                {fields && (
                  <ActionForm action={testPaymentProvider} className="flex flex-wrap items-center gap-2 border-t pt-3">
                    <input type="hidden" name="provider" value={row.provider} />
                    <SubmitButton size="sm" variant="outline"><CheckCircle2 className="h-4 w-4" /> Test connection</SubmitButton>
                    <span className="text-xs text-muted-foreground">Checks the saved keys with {row.provider === "MTN_MOMO" ? "MTN" : "Airtel"}. No money moves.</span>
                  </ActionForm>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
