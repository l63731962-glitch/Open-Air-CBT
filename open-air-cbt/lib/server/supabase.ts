import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

const URL_ = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;

// Per-request client that reads/writes the student's session cookies.
export async function sbServer() {
  const store = await cookies();
  return createServerClient(URL_(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => { try { list.forEach(({ name, value, options }) => store.set(name, value, options)); } catch { /* called from a Server Component: middleware refreshes cookies */ } },
    },
  });
}

// Service-role client: bypasses RLS. Server only, never import from a client component.
let admin: SupabaseClient | null = null;
export const sbAdmin = (): SupabaseClient =>
  (admin ??= createClient(URL_(), process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }));
