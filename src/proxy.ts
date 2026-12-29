import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  // An email link that came back to the home page (Supabase's default Site URL): finish signing in
  const sp = request.nextUrl.searchParams;
  if (request.nextUrl.pathname === "/" && (sp.has("code") || sp.has("token_hash"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/callback";
    return NextResponse.redirect(url);
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: { name: string; value: string; options: CookieOptions }[],
          headers: Record<string, string>
        ) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options as Parameters<typeof supabaseResponse.cookies.set>[2])
          );
          Object.entries(headers).forEach(([key, value]) =>
            supabaseResponse.headers.set(key, value)
          );
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  // Public routes — always accessible
  // /opengraph-image is the link-preview card that WhatsApp, Facebook etc. fetch without signing in
  const publicRoutes = ["/", "/opengraph-image", "/auth/login", "/auth/register", "/auth/forgot-password", "/auth/reset-password", "/auth/confirm", "/auth/callback", "/contact", "/privacy", "/terms"];
  // "/" must match exactly — every path starts with "/", so a prefix check made every route public.
  const isPublicRoute = publicRoutes.some((route) =>
    route === "/" ? pathname === "/" : pathname === route || pathname.startsWith(`${route}/`)
  );

  // API calls get a JSON 401 (the app shows "Please sign in again"), not an HTML login page
  // Scheduled jobs authenticate with CRON_SECRET inside the route, not with a session.
  // MTN/Airtel payment notifications come without a session; the route re-checks every
  // payment with the network's API, so the message itself is never trusted.
  const noSessionApi = pathname.startsWith("/api/cron/") || pathname.startsWith("/api/payments/callback/");
  if (!user && pathname.startsWith("/api/") && !noSessionApi) {
    return NextResponse.json({ error: "Your session expired. Please sign in again." }, { status: 401 });
  }

  if (!user && !isPublicRoute && !noSessionApi) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/auth/login";
    redirectUrl.searchParams.set("redirectedFrom", pathname);
    return NextResponse.redirect(redirectUrl);
  }

  if (user && (pathname === "/auth/login" || pathname === "/auth/register")) {
    // Already signed in: staff go to the admin portal, everyone else to the chat
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    const role = (profile as { role?: string } | null)?.role;
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = ["PLATFORM_ADMIN", "RESEARCH_ADMIN", "SUPPORT_AGENT"].includes(role ?? "")
      ? "/admin"
      : "/dashboard/chat";
    redirectUrl.search = "";
    return NextResponse.redirect(redirectUrl);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
