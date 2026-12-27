"use client";

import { useTransition, useState } from "react";
import { toast } from "sonner";
import { Loader2, Rocket, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signInAsDemo, type DemoAccount } from "./demo-actions";

const ACCOUNTS: { key: DemoAccount; label: string; hint: string; Icon: typeof Rocket }[] = [
  { key: "entrepreneur", label: "Entrepreneur demo", hint: "Starting a business", Icon: Rocket },
  { key: "admin", label: "Admin demo", hint: "System admin portal", Icon: ShieldCheck },
];

export function DemoLoginButtons() {
  const [pending, startTransition] = useTransition();
  const [active, setActive] = useState<DemoAccount | null>(null);

  const go = (key: DemoAccount) => {
    setActive(key);
    startTransition(async () => {
      const res = await signInAsDemo(key);
      if (res?.error) {
        toast.error(res.error);
        setActive(null);
      }
    });
  };

  return (
    <div className="space-y-3">
      <div className="relative text-center text-xs text-muted-foreground">
        <span className="relative z-10 bg-background px-2">or try a demo account</span>
        <div className="absolute inset-x-0 top-1/2 border-t" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {ACCOUNTS.map(({ key, label, hint, Icon }) => (
          <Button
            key={key}
            type="button"
            variant="outline"
            className="h-auto flex-col gap-1 py-3"
            disabled={pending}
            onClick={() => go(key)}
          >
            {pending && active === key ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
            <span className="text-sm font-medium">{label}</span>
            <span className="text-xs text-muted-foreground font-normal">{hint}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}
