import Link from "next/link";
import { ArrowLeft, Home } from "lucide-react";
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
            <Logo size={32} className="whitespace-nowrap" textClassName="text-lg sm:text-xl" />
          </Link>
          <div className="flex items-center gap-0.5 sm:gap-2">
            <Link href="/" aria-label="Home page">
              <Button variant="ghost" size="sm" className="h-10 min-w-10 px-2 sm:px-3">
                <Home className="h-4 w-4" /><span className="hidden sm:inline">Home</span>
              </Button>
            </Link>
            {user ? (
              <Link href="/dashboard"><Button size="sm" className="h-10 px-3">Dashboard</Button></Link>
            ) : (
              <>
                <Link href="/auth/login"><Button variant="ghost" size="sm" className="h-10 px-2 sm:px-3">Sign in</Button></Link>
                <Link href="/auth/register"><Button size="sm" className="h-10 px-3">Start free</Button></Link>
              </>
            )}
          </div>
        </div>
      </nav>
      <main className="flex-1">
        <div className="container mx-auto max-w-4xl px-4 pt-4 sm:pt-6">
          <Link href={user ? "/dashboard" : "/"}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" />
            {user ? "Back to dashboard" : "Back to home"}
          </Link>
        </div>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
