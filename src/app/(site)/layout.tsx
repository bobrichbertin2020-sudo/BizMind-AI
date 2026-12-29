import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { SiteFooter } from "@/components/site/site-footer";

/** Public pages: Contact, Privacy, Terms. Open to everyone, signed in or not. */
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <nav className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center justify-between px-4">
          <Link href="/" aria-label="BizMind AI home">
            <Logo size={32} />
          </Link>
          {user ? (
            <Link href="/dashboard"><Button size="sm">Go to dashboard</Button></Link>
          ) : (
            <div className="flex items-center gap-1 sm:gap-2">
              <Link href="/auth/login"><Button variant="ghost" size="sm" className="px-2.5 sm:px-3">Sign in</Button></Link>
              <Link href="/auth/register"><Button size="sm" className="px-3">Start free</Button></Link>
            </div>
          )}
        </div>
      </nav>
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
