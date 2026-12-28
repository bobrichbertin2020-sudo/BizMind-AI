import Link from "next/link";
import { cn } from "@/lib/utils";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export function PageHeader({ title, description, actions }: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="text-muted-foreground text-sm mt-1">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

export function StatCard({ label, value, hint, href, tone = "default" }: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  href?: string;
  tone?: "default" | "warning" | "danger";
}) {
  const body = (
    <Card className={cn("h-full transition-colors", href && "hover:border-primary/50")}>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
        <p
          className={cn(
            "text-2xl font-bold mt-1 tabular-nums",
            tone === "warning" && "text-yellow-600 dark:text-yellow-400",
            tone === "danger" && "text-destructive"
          )}
        >
          {value}
        </p>
        {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
      </CardContent>
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

const STATUS_VARIANT: Record<string, BadgeProps["variant"]> = {
  ACTIVE: "success",
  COMPLETED: "success",
  APPROVED: "success",
  TRIAL: "info",
  RUNNING: "info",
  PENDING: "warning",
  PENDING_REVIEW: "warning",
  PAST_DUE: "warning",
  INACTIVE: "secondary",
  CANCELLED: "secondary",
  REFUNDED: "secondary",
  FAILED: "destructive",
  ERROR: "destructive",
  SUSPENDED: "destructive",
  REJECTED: "destructive",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={STATUS_VARIANT[status] ?? "outline"} className="text-[11px] whitespace-nowrap">
      {status.replace(/_/g, " ")}
    </Badge>
  );
}

/** Tabs driven by the `?tab=` query param so each tab loads only its own data. */
export function LinkTabs({ base, current, tabs }: {
  base: string;
  current: string;
  tabs: { id: string; label: string; count?: number }[];
}) {
  return (
    <div className="inline-flex flex-wrap h-auto items-center rounded-md bg-muted p-1 text-muted-foreground gap-1">
      {tabs.map((t) => (
        <Link
          key={t.id}
          href={`${base}?tab=${t.id}`}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-sm px-3 py-2.5 [@media(pointer:fine)]:py-1.5 text-sm font-medium transition-all",
            current === t.id ? "bg-background text-foreground shadow-sm" : "hover:text-foreground"
          )}
        >
          {t.label}
          {t.count !== undefined && t.count > 0 && (
            <span className="rounded-full bg-primary/10 text-primary px-1.5 text-[11px] tabular-nums">{t.count}</span>
          )}
        </Link>
      ))}
    </div>
  );
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="p-8 text-center text-sm text-muted-foreground">{children}</td>
    </tr>
  );
}

export function Pager({ base, page, pageSize, total, params }: {
  base: string;
  page: number;
  pageSize: number;
  total: number;
  params?: Record<string, string | undefined>;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams();
    Object.entries(params ?? {}).forEach(([k, v]) => v && q.set(k, v));
    q.set("page", String(p));
    return `${base}?${q.toString()}`;
  };
  return (
    <div className="flex items-center justify-between text-sm text-muted-foreground">
      <span>Page {page} of {pages} · {total} total</span>
      <div className="flex gap-2">
        {page > 1 && <Link className="underline" href={href(page - 1)}>Previous</Link>}
        {page < pages && <Link className="underline" href={href(page + 1)}>Next</Link>}
      </div>
    </div>
  );
}
