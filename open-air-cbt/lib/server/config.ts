import type { Config, RenderPlan, ResendPlan, SupabasePlan, Workspace } from "../pricing";

export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? "anyanwumichael1800@gmail.com").trim().toLowerCase();
export const isAdminEmail = (e?: string | null) => !!e && e.trim().toLowerCase() === ADMIN_EMAIL;

export const supabaseConfigured = () =>
  !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY);
// Local preview only: needs DEMO_MODE=true AND no Supabase keys. Never set DEMO_MODE on Render.
export const demoMode = () => process.env.DEMO_MODE === "true" && !supabaseConfigured();
export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

const pick = <T extends string>(v: string | undefined, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
export function serverConfig(): Config {
  return {
    renderPlan: pick<RenderPlan>(process.env.RENDER_PLAN?.toLowerCase(), ["free", "starter", "standard", "pro"], "free"),
    workspace: pick<Workspace>(process.env.RENDER_WORKSPACE?.toLowerCase(), ["hobby", "pro"], "hobby"),
    resendPlan: pick<ResendPlan>(process.env.RESEND_PLAN?.toLowerCase(), ["free", "pro", "pro100"], "free"),
    supabasePlan: pick<SupabasePlan>(process.env.SUPABASE_PLAN?.toLowerCase(), ["free", "pro"], "free"),
    usdNgn: Number(process.env.USD_NGN_RATE) > 0 ? Number(process.env.USD_NGN_RATE) : 1500,
    alocNgnPerCall: Number(process.env.ALOC_COST_NGN_PER_CALL) > 0 ? Number(process.env.ALOC_COST_NGN_PER_CALL) : 0,
  };
}
