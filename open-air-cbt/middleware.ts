import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Signed-out visitors are sent to /login. (API routes check the session themselves and return 401.)
export async function middleware(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    if (process.env.DEMO_MODE === "true") return NextResponse.next(); // local preview only
    return new NextResponse("Server setup incomplete: Supabase keys are missing.", { status: 503 });
  }
  let res = NextResponse.next({ request: req });
  const sb = createServerClient(url, anon, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await sb.auth.getUser();
  const path = req.nextUrl.pathname;
  if (!user && path !== "/login") {
    const to = req.nextUrl.clone();
    to.pathname = "/login"; to.search = ""; to.searchParams.set("next", path === "/billing/callback" ? "/billing/callback" + req.nextUrl.search : path);
    return NextResponse.redirect(to);
  }
  if (user && path === "/login") { const to = req.nextUrl.clone(); to.pathname = "/"; to.search = ""; return NextResponse.redirect(to); }
  return res;
}

export const config = { matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|sw.js|manifest.webmanifest|icons/).*)"] };
