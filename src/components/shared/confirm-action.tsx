"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";

export type ActionOutcome = { ok: true; message?: string } | { ok: false; error: string };

/**
 * A button that asks "are you sure?" before running an action (delete, archive, ...).
 * `typeToConfirm`: the user must type this text first (for actions that can't be undone).
 * After success: goes to `redirectTo`, or refreshes the page.
 */
export function ConfirmAction({
  children, title, description, confirmLabel = "Confirm", destructive = false, typeToConfirm,
  action, redirectTo, successMessage, variant, size = "sm", className, ariaLabel,
}: {
  children: ReactNode;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  typeToConfirm?: string;
  action: () => Promise<ActionOutcome>;
  redirectTo?: string;
  successMessage?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  className?: string;
  ariaLabel?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, start] = useTransition();
  const matches = !typeToConfirm || typed.trim().toLowerCase() === typeToConfirm.trim().toLowerCase();

  function run() {
    start(async () => {
      const r = await action();
      if (!r.ok) { toast.error(r.error); return; }
      toast.success(r.message ?? successMessage ?? "Done");
      setOpen(false);
      setTyped("");
      if (redirectTo) router.push(redirectTo);
      else router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!pending) { setOpen(o); if (!o) setTyped(""); } }}>
      <DialogTrigger asChild>
        <Button type="button" variant={variant ?? "outline"} size={size} className={className} aria-label={ariaLabel}>
          {children}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild><div className="space-y-2">{description}</div></DialogDescription>
        </DialogHeader>
        {typeToConfirm && (
          <div className="space-y-1.5">
            <Label htmlFor="confirm-text">Type <span className="font-mono font-semibold break-all">{typeToConfirm}</span> to confirm</Label>
            <Input id="confirm-text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
          <Button type="button" variant={destructive ? "destructive" : "default"} onClick={run} disabled={pending || !matches}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
