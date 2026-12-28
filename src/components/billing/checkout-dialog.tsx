"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Smartphone, XCircle, FlaskConical } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { normalizeRwandaPhone, networkOf, validatePhoneFor, type Network } from "@/lib/payments/phone";

export type CheckoutPlan = { id: string; name: string; price: number; interval: string };
export type CheckoutProvider = { provider: string; display_name: string; environment: string };

type View = {
  id: string; status: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED" | "CANCELLED";
  provider: string; amount: number; currency: string; planName: string | null;
  failureReason: string | null; expiresAt: string | null; periodEnd: string | null; invoiceNumber: string | null;
};

const POLL_MS = 3000;
const NET_STYLE: Record<string, string> = {
  MTN_MOMO: "data-[on=true]:border-yellow-400 data-[on=true]:bg-yellow-50 dark:data-[on=true]:bg-yellow-950/30",
  AIRTEL_MONEY: "data-[on=true]:border-red-400 data-[on=true]:bg-red-50 dark:data-[on=true]:bg-red-950/30",
  TEST: "data-[on=true]:border-brand-500 data-[on=true]:bg-brand-50 dark:data-[on=true]:bg-brand-950/30",
};

export function CheckoutDialog({ plan, providers, defaultPhone, renewing, open, onOpenChange }: {
  plan: CheckoutPlan;
  providers: CheckoutProvider[];
  defaultPhone: string | null;
  renewing: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const guess = defaultPhone ? networkOf(normalizeRwandaPhone(defaultPhone) ?? "") : null;
  const initial = providers.find((p) => p.provider === guess)?.provider ?? providers[0]?.provider ?? "";
  const [provider, setProvider] = useState(initial);
  const [phone, setPhone] = useState(defaultPhone ?? "");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const isTest = provider === "TEST";
  const sandbox = providers.find((p) => p.provider === provider)?.environment === "sandbox" && !isTest;

  // Poll while the prompt is on the user's phone
  useEffect(() => {
    if (!view || view.status !== "PENDING") return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch(`/api/payments/${view.id}`, { cache: "no-store" });
        if (!r.ok) return;
        const next = (await r.json()) as View;
        if (!stop) setView(next);
      } catch { /* try again next tick */ }
    };
    const id = setInterval(tick, POLL_MS);
    return () => { stop = true; clearInterval(id); };
  }, [view]);

  // Countdown
  useEffect(() => {
    if (view?.status !== "PENDING") return;
    timer.current = setInterval(() => setNow(Date.now()), 1000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [view?.status]);

  useEffect(() => {
    if (view?.status === "COMPLETED") router.refresh();
  }, [view?.status, router]);

  function close(next: boolean) {
    onOpenChange(next);
    if (!next && view?.status !== "PENDING") setView(null);
  }

  async function pay() {
    setPhoneError(null);
    if (!isTest) {
      const v = validatePhoneFor(provider as Network, phone);
      if (!v.ok) { setPhoneError(v.error); return; }
    }
    setStarting(true);
    try {
      const r = await fetch("/api/payments/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: plan.id, provider, phone }),
      });
      const j = (await r.json()) as { paymentId?: string; resumed?: boolean; error?: string };
      if (!r.ok || !j.paymentId) throw new Error(j.error ?? "Couldn't start the payment");
      if (j.resumed) toast.info("You already have a payment waiting. Showing it now.");
      const s = await fetch(`/api/payments/${j.paymentId}`, { cache: "no-store" });
      setView((await s.json()) as View);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setStarting(false);
    }
  }

  async function simulate(outcome: "approve" | "decline") {
    if (!view) return;
    const r = await fetch(`/api/payments/${view.id}/simulate`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outcome }),
    });
    const j = await r.json();
    if (!r.ok) toast.error(j.error ?? "Couldn't simulate");
    else setView(j as View);
  }

  const secondsLeft = view?.expiresAt ? Math.max(0, Math.round((new Date(view.expiresAt).getTime() - now) / 1000)) : 0;
  const days = plan.interval === "yearly" ? 365 : 30;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md">
        {!view && (
          <>
            <DialogHeader>
              <DialogTitle>{renewing ? `Renew ${plan.name}` : `Subscribe to ${plan.name}`}</DialogTitle>
              <DialogDescription>
                {formatCurrency(plan.price)} for {days} days. Pay with mobile money: you&apos;ll confirm with your PIN on your phone.
              </DialogDescription>
            </DialogHeader>

            {providers.length === 0 ? (
              <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                Mobile money payments are opening soon. Please check back in a little while.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Pay with</Label>
                  <div className={cn("grid gap-2", providers.length > 2 ? "grid-cols-3" : providers.length === 2 ? "grid-cols-2" : "grid-cols-1")}>
                    {providers.map((p) => (
                      <button key={p.provider} type="button" data-on={provider === p.provider}
                        onClick={() => { setProvider(p.provider); setPhoneError(null); }}
                        className={cn("flex min-h-12 flex-col items-center justify-center rounded-md border px-2 py-2 text-sm font-medium transition-colors", NET_STYLE[p.provider])}
                        aria-pressed={provider === p.provider}>
                        {p.provider === "TEST" ? <FlaskConical className="mb-0.5 h-4 w-4" /> : <Smartphone className="mb-0.5 h-4 w-4" />}
                        {p.provider === "MTN_MOMO" ? "MTN MoMo" : p.provider === "AIRTEL_MONEY" ? "Airtel Money" : "Test"}
                      </button>
                    ))}
                  </div>
                </div>

                {!isTest && (
                  <div className="space-y-1.5">
                    <Label htmlFor="pay-phone">{provider === "MTN_MOMO" ? "MTN" : "Airtel"} mobile money number</Label>
                    <Input id="pay-phone" inputMode="tel" autoComplete="tel" value={phone}
                      placeholder={provider === "MTN_MOMO" ? "078 123 4567" : "073 123 4567"}
                      onChange={(e) => { setPhone(e.target.value); setPhoneError(null); }} />
                    {phoneError && <p className="text-xs text-destructive">{phoneError}</p>}
                  </div>
                )}

                {isTest && (
                  <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
                    Test payment: no money moves. On the next screen, choose Approve or Decline as if you were the phone.
                  </p>
                )}
                {sandbox && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">This network is in sandbox (testing) mode.</p>
                )}

                <div className="flex items-center justify-between rounded-md border p-3 text-sm">
                  <span>Total</span>
                  <span className="font-semibold tabular-nums">{formatCurrency(plan.price)}</span>
                </div>

                <Button className="w-full" onClick={pay} disabled={starting || !provider}>
                  {starting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Pay {formatCurrency(plan.price)}
                </Button>
              </div>
            )}
          </>
        )}

        {view?.status === "PENDING" && (
          <div className="space-y-4 py-2 text-center">
            <DialogHeader className="items-center text-center sm:text-center">
              <div className="mx-auto mb-1 flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 dark:bg-brand-950/40">
                <Smartphone className="h-7 w-7 animate-pulse text-brand-600" />
              </div>
              <DialogTitle>Check your phone</DialogTitle>
              <DialogDescription>
                {view.provider === "TEST"
                  ? "Test payment: approve or decline below."
                  : <>Enter your mobile money PIN to pay <strong>{formatCurrency(view.amount, view.currency)}</strong> for {view.planName ?? plan.name}.</>}
              </DialogDescription>
            </DialogHeader>

            <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Waiting for confirmation… {secondsLeft > 0 && <span className="tabular-nums">{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}</span>}
            </p>

            {view.provider === "MTN_MOMO" && (
              <p className="text-xs text-muted-foreground">No prompt? Dial <strong>*182*7*1#</strong> to see payments waiting for your approval.</p>
            )}

            {view.provider === "TEST" && (
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={() => simulate("approve")}><CheckCircle2 className="h-4 w-4" /> Approve</Button>
                <Button variant="outline" onClick={() => simulate("decline")}><XCircle className="h-4 w-4" /> Decline</Button>
              </div>
            )}

            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Close: I&apos;ll confirm later</Button>
            <p className="text-[11px] text-muted-foreground">If you approve after closing, your plan still activates.</p>
          </div>
        )}

        {view?.status === "COMPLETED" && (
          <div className="space-y-4 py-2 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-brand-600" />
            <DialogHeader className="items-center text-center sm:text-center">
              <DialogTitle>Payment received, thank you!</DialogTitle>
              <DialogDescription>
                You&apos;re on <strong>{view.planName ?? plan.name}</strong>
                {view.periodEnd ? <> until <strong>{formatDate(view.periodEnd)}</strong></> : null}. Your new limits apply now.
              </DialogDescription>
            </DialogHeader>
            {view.invoiceNumber && <p className="text-xs text-muted-foreground">Invoice {view.invoiceNumber}</p>}
            <Button className="w-full" onClick={() => close(false)}>Done</Button>
          </div>
        )}

        {view && (view.status === "FAILED" || view.status === "CANCELLED") && (
          <div className="space-y-4 py-2 text-center">
            <XCircle className="mx-auto h-12 w-12 text-destructive" />
            <DialogHeader className="items-center text-center sm:text-center">
              <DialogTitle>Payment didn&apos;t go through</DialogTitle>
              <DialogDescription>{view.failureReason ?? "The payment wasn't completed."} No money was taken.</DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => close(false)}>Close</Button>
              <Button onClick={() => setView(null)}>Try again</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Button that opens the checkout for one plan. */
export function SubscribeButton({ plan, providers, defaultPhone, renewing, label, variant = "default", className }: {
  plan: CheckoutPlan; providers: CheckoutProvider[]; defaultPhone: string | null; renewing: boolean;
  label: string; variant?: "default" | "outline"; className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant={variant} className={cn("w-full", className)} onClick={() => setOpen(true)}>{label}</Button>
      <CheckoutDialog plan={plan} providers={providers} defaultPhone={defaultPhone} renewing={renewing} open={open} onOpenChange={setOpen} />
    </>
  );
}
