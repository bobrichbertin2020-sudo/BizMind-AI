import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

/** "← Back" link to an explicit parent page (predictable, unlike browser history). */
export function BackButton({ href, label = "Back" }: { href: string; label?: string }) {
  return (
    <Link href={href}>
      <Button variant="ghost" size="sm" className="h-8 -ml-2 gap-1.5 text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" />
        {label}
      </Button>
    </Link>
  );
}
