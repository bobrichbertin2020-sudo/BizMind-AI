"use client";

import { useRef } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { ActionResult } from "@/lib/admin/auth";

interface ActionFormProps {
  action: (fd: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  /** Ask for confirmation before submitting. */
  confirm?: string;
  /** Ask for a free-text reason; stored in the field named `reason`. */
  promptReason?: string;
  className?: string;
}

/** Form that calls a server action and shows the result as a toast. */
export function ActionForm({ action, children, confirm, promptReason, className }: ActionFormProps) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);

  async function run(fd: FormData) {
    if (confirm && !window.confirm(confirm)) return;
    if (promptReason) {
      const reason = window.prompt(promptReason);
      if (reason === null) return;
      fd.set("reason", reason);
    }
    const result = await action(fd);
    if (result.ok) {
      if (result.message) toast.success(result.message);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  return (
    <form ref={formRef} action={run} className={className}>
      {children}
    </form>
  );
}

export function SubmitButton({ children, ...props }: ButtonProps) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} {...props}>
      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </Button>
  );
}

/** Native select styled like the Input component (posts with the form). */
export function NativeSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const { className = "", ...rest } = props;
  return (
    <select
      className={`h-10 [@media(pointer:fine)]:h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
      {...rest}
    />
  );
}
