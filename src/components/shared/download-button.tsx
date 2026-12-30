import { FileDown, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";

/** A download link styled as a button: Excel or PDF. */
export function DownloadButton({ href, kind = "excel", label }: { href: string; kind?: "excel" | "pdf"; label?: string }) {
  const Icon = kind === "pdf" ? FileDown : FileSpreadsheet;
  return (
    <a href={href} download>
      <Button type="button" variant="outline" size="sm">
        <Icon className="h-4 w-4" /> {label ?? (kind === "pdf" ? "Download PDF" : "Download Excel")}
      </Button>
    </a>
  );
}
