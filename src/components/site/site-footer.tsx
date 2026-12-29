import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { SITE } from "@/lib/site";

/** Footer for the public pages (home, Contact, Privacy, Terms). */
export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="container mx-auto px-4 py-8">
        <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
          <Logo size={24} textClassName="text-base" />
          <div className="text-center text-xs text-muted-foreground">
            <p>© {new Date().getFullYear()} {SITE.name}. Made with ❤️ for African entrepreneurs.</p>
            <p className="mt-1">Created by <span className="font-semibold text-foreground">{SITE.creator}</span></p>
          </div>
          <nav className="flex gap-2 text-xs text-muted-foreground" aria-label="Footer">
            <Link href="/privacy" className="px-2 py-2.5 hover:text-foreground">Privacy</Link>
            <Link href="/terms" className="px-2 py-2.5 hover:text-foreground">Terms</Link>
            <Link href="/contact" className="px-2 py-2.5 hover:text-foreground">Contact</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
