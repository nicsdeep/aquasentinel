import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicSupabaseConfig } from "@/lib/env";

/**
 * Server-side sign-in check (ALL_SYSTEMS §12). Before a signed-in screen renders, the server asks Supabase Auth to
 * confirm the session (getUser validates the token with Auth, it does not trust the cookie alone) and refreshes it.
 * Signed-out visitors go to /sign-in; signed-in people who open /sign-in go to their workspace.
 * What each person may see and do is still enforced in the database (RLS and role-checked functions).
 */
export async function proxy(request: NextRequest) {
  const config = getPublicSupabaseConfig();
  if (!config) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies) => {
        cookies.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  const signedIn = !!data.user;
  const onSignIn = request.nextUrl.pathname === "/sign-in";

  if (!signedIn && !onSignIn) return redirect(request, "/sign-in", response);
  // The browser reports its session ended (`?ended=1`, sent by the app shell): show sign-in instead of bouncing back,
  // so a session the browser cannot use never causes a redirect loop. Signing in again replaces it.
  if (signedIn && onSignIn && !request.nextUrl.searchParams.has("ended")) return redirect(request, "/dashboard", response);
  return response;
}

/** Redirect while keeping any refreshed session cookies. */
function redirect(request: NextRequest, path: string, from: NextResponse) {
  const to = NextResponse.redirect(new URL(path, request.url));
  from.cookies.getAll().forEach((c) => to.cookies.set(c));
  return to;
}

export const config = {
  // Every signed-in module in the sidebar (src/lib/nav/modules.ts; a unit test keeps the two lists in step).
  matcher: [
    "/dashboard/:path*", "/users/:path*", "/water-systems", "/infrastructure", "/smart-meters", "/alerts/:path*", "/maintenance",
    "/customers", "/billing", "/communications/:path*", "/reports", "/security-audit", "/settings", "/organisations", "/sign-in",
  ],
};
