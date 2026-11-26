// Pure cost model, shared by the server (alerts) and the admin page (what-if). No secrets here.
// Provider prices: checked Nov 2026 on each vendor's pricing page. Update the numbers below if they change.
import { PRICE_KOBO } from "./plan";

export const PRICING_AS_OF = "Nov 2026";

// "live" = rule-of-thumb comfortable concurrent users for this server size (an estimate, not a vendor figure).
export const RENDER_PLANS = {
  free: { usd: 0, label: "Free", live: 20, note: "0.1 CPU, 512 MB, sleeps after 15 min idle" },
  starter: { usd: 7, label: "Starter", live: 100, note: "0.5 CPU, 512 MB, always on" },
  standard: { usd: 25, label: "Standard", live: 300, note: "1 CPU, 2 GB" },
  pro: { usd: 85, label: "Pro", live: 700, note: "2 CPU, 4 GB" },
} as const;
export type RenderPlan = keyof typeof RENDER_PLANS;

export const WORKSPACES = { hobby: { usd: 0, bandwidthGB: 5 }, pro: { usd: 25, bandwidthGB: 100 } } as const;
export type Workspace = keyof typeof WORKSPACES;
export const BANDWIDTH_USD_PER_GB = 0.15;

export const RESEND_PLANS = {
  free: { usd: 0, label: "Free", month: 3000, day: 100 },
  pro: { usd: 20, label: "Pro 50k", month: 50000, day: 0 },
  pro100: { usd: 35, label: "Pro 100k", month: 100000, day: 0 },
} as const;
export type ResendPlan = keyof typeof RESEND_PLANS;

export const SUPABASE_PLANS = {
  free: { usd: 0, label: "Free", dbMB: 500, mau: 50000, egressGB: 5 },
  pro: { usd: 25, label: "Pro", dbMB: 8192, mau: 100000, egressGB: 250 },
} as const;
export type SupabasePlan = keyof typeof SUPABASE_PLANS;

// Paystack local fee: 1.5% + N100 (N100 waived under N2,500), capped at N2,000.
export const paystackFeeKobo = (kobo: number) => Math.min(Math.round(kobo * 0.015) + (kobo >= 250000 ? 10000 : 0), 200000);

const PAGE_WEIGHT_BYTES = 350_000; // first load of the app shell (later loads come from the service-worker cache)
const SB_BYTES_PER_API_REQUEST = 4_000; // estimated Supabase egress caused by one API request

export interface Usage {
  totalUsers: number; liveNow: number; peakLive: number; mau: number; subscribers: number;
  revenueKobo: number; feesKobo: number;
  emailsMonth: number; emailsPeakDay: number;
  apiRequests: number; apiBytes: number; pageOpens: number; dbBytes: number;
  alocQuestionCalls: number; alocExplainCalls: number;
  dayOfMonth: number; daysInMonth: number;
}
export interface Config {
  renderPlan: RenderPlan; workspace: Workspace; resendPlan: ResendPlan; supabasePlan: SupabasePlan;
  usdNgn: number; alocNgnPerCall: number;
}
export type Level = "ok" | "watch" | "upgrade";
export interface Meter {
  id: string; service: "Render" | "Resend" | "Supabase"; label: string; unit: string;
  used: number; projected: number; limit: number; pct: number; projPct: number; status: Level; detail: string;
}
export interface Alert { level: "info" | "watch" | "upgrade"; service: string; title: string; text: string }
export interface Evaluation {
  meters: Meter[]; alerts: Alert[]; overall: Level;
  current: { render: RenderPlan; workspace: Workspace; resend: ResendPlan; supabase: SupabasePlan };
  recommended: { render: RenderPlan; workspace: Workspace; resend: ResendPlan; supabase: SupabasePlan };
  costUsd: { current: number; recommended: number; bandwidthOverage: number };
  costNgn: { current: number; recommended: number };
  money: { mrrNgn: number; feesNgn: number; alocNgn: number; netNgn: number; breakEvenSubscribers: number; revenueMonthNgn: number };
}

const worse = (a: Level, b: Level): Level => (a === "upgrade" || b === "upgrade" ? "upgrade" : a === "watch" || b === "watch" ? "watch" : "ok");
const sev = { upgrade: 0, watch: 1, info: 2 } as const;

export function evaluate(u: Usage, c: Config): Evaluation {
  const scale = (v: number) => Math.round((v / Math.max(u.dayOfMonth, 5)) * u.daysInMonth);
  const rp = RENDER_PLANS[c.renderPlan], ws = WORKSPACES[c.workspace], rs = RESEND_PLANS[c.resendPlan], sp = SUPABASE_PLANS[c.supabasePlan];
  const bwGB = (u.apiBytes + u.pageOpens * PAGE_WEIGHT_BYTES) / 1e9;
  const bwProj = scale(bwGB * 1e9) / 1e9;
  const egrGB = (u.apiRequests * SB_BYTES_PER_API_REQUEST) / 1e9;
  const egrProj = scale(egrGB * 1e9) / 1e9;
  const dbMB = u.dbBytes / 1e6;

  const mk = (m: Omit<Meter, "pct" | "projPct" | "status">): Meter => {
    const pct = m.limit ? (m.used / m.limit) * 100 : 0;
    const projPct = m.limit ? (m.projected / m.limit) * 100 : 0;
    return { ...m, pct, projPct, status: projPct >= 100 ? "upgrade" : projPct >= 70 ? "watch" : "ok" };
  };
  const meters: Meter[] = [
    mk({ id: "render_live", service: "Render", label: "Server capacity", unit: "live users", used: u.peakLive, projected: u.peakLive, limit: rp.live, detail: `Peak live users this month vs what a ${rp.label} server handles comfortably (rule of thumb).` }),
    mk({ id: "render_bw", service: "Render", label: "Bandwidth", unit: "GB", used: bwGB, projected: bwProj, limit: ws.bandwidthGB, detail: "Data sent to students (pages, questions). Extra GB are billed per GB, not blocked." }),
    mk({ id: "resend_month", service: "Resend", label: "Emails this month", unit: "emails", used: u.emailsMonth, projected: scale(u.emailsMonth), limit: rs.month, detail: "Sign-in codes, welcome, receipts and reminders." }),
    ...(rs.day ? [mk({ id: "resend_day", service: "Resend", label: "Busiest email day", unit: "emails/day", used: u.emailsPeakDay, projected: u.emailsPeakDay, limit: rs.day, detail: "Free plan stops sending at 100 a day, so sign-in codes would fail." })] : []),
    mk({ id: "supa_db", service: "Supabase", label: "Database size", unit: "MB", used: dbMB, projected: dbMB, limit: sp.dbMB, detail: "Grows with results history." }),
    mk({ id: "supa_mau", service: "Supabase", label: "Monthly active students", unit: "users", used: u.mau, projected: u.mau, limit: sp.mau, detail: "Students who used the app in the last 30 days." }),
    mk({ id: "supa_egress", service: "Supabase", label: "Egress (estimate)", unit: "GB", used: egrGB, projected: egrProj, limit: sp.egressGB, detail: "Estimated from API request volume." }),
  ];

  // Cheapest plan that keeps projected use under 80% of limits (plus reliability rules once students pay).
  const order: RenderPlan[] = ["free", "starter", "standard", "pro"];
  let rRec: RenderPlan = order.find((p) => u.peakLive <= 0.8 * RENDER_PLANS[p].live) ?? "pro";
  if (u.subscribers > 0 && rRec === "free") rRec = "starter";
  const hobbyCost = BANDWIDTH_USD_PER_GB * Math.max(0, bwProj - 5);
  const proWsCost = 25 + BANDWIDTH_USD_PER_GB * Math.max(0, bwProj - 100);
  const wsRec: Workspace = proWsCost < hobbyCost ? "pro" : "hobby";
  // Bandwidth is billed per extra GB, never blocked: only call it an upgrade when a Pro workspace becomes the cheaper option.
  const bwMeter = meters.find((m) => m.id === "render_bw");
  if (bwMeter && c.workspace === "hobby") bwMeter.status = wsRec === "pro" ? "upgrade" : bwMeter.projPct >= 70 ? "watch" : "ok";
  const emailsProj = scale(u.emailsMonth);
  const resRec: ResendPlan = emailsProj > 0.8 * 50000 ? "pro100" : emailsProj > 0.8 * 3000 || u.emailsPeakDay > 0.8 * 100 ? "pro" : "free";
  const supRec: SupabasePlan = dbMB > 0.8 * 500 || u.mau > 0.8 * 50000 || egrProj > 0.8 * 5 || u.subscribers > 0 ? "pro" : "free";

  const overage = (w: Workspace, gb: number) => BANDWIDTH_USD_PER_GB * Math.max(0, gb - WORKSPACES[w].bandwidthGB);
  const bwOver = overage(c.workspace, bwProj);
  const usdCurrent = rp.usd + ws.usd + bwOver + rs.usd + sp.usd;
  const usdRec = RENDER_PLANS[rRec].usd + WORKSPACES[wsRec].usd + overage(wsRec, bwProj) + RESEND_PLANS[resRec].usd + SUPABASE_PLANS[supRec].usd;

  const alerts: Alert[] = [];
  for (const m of meters) {
    if (m.status === "ok") continue;
    const same = m.id === "render_bw" ? false : m.service === "Render" ? rRec === c.renderPlan : m.service === "Resend" ? resRec === c.resendPlan : supRec === c.supabasePlan;
    const fix = same ? "Not urgent yet, but plan the upgrade before it reaches 100%."
      : m.service === "Render" ? (m.id === "render_bw" ? `Extra bandwidth costs about $${bwOver.toFixed(2)} this month${wsRec === "pro" ? "; a Pro workspace ($25) is now cheaper" : ""}.` : `Move to Render ${RENDER_PLANS[rRec].label} ($${RENDER_PLANS[rRec].usd}/mo).`)
      : m.service === "Resend" ? `Move to Resend ${RESEND_PLANS[resRec].label} ($${RESEND_PLANS[resRec].usd}/mo).` : `Move to Supabase ${SUPABASE_PLANS[supRec].label} ($${SUPABASE_PLANS[supRec].usd}/mo).`;
    alerts.push({ level: m.status === "upgrade" ? "upgrade" : "watch", service: m.service, title: `${m.label} at ${Math.round(m.projPct)}% of the ${m.service} ${m.id === "render_bw" ? "free allowance" : "limit"}`, text: `On pace for ${Math.round(m.projected * 10) / 10} of ${m.limit} ${m.unit}. ${fix}` });
  }
  if (c.renderPlan === "free" && (u.subscribers > 0 || u.peakLive >= 5))
    alerts.push({ level: u.subscribers > 0 ? "upgrade" : "watch", service: "Render", title: "Free Render server sleeps when idle", text: "After 15 minutes without visitors the first student waits about a minute for the app to wake up. Paying students should be on Starter ($7/mo), which stays on." });
  if (c.supabasePlan === "free" && u.subscribers > 0)
    alerts.push({ level: "watch", service: "Supabase", title: "Free Supabase projects pause after 1 week of no activity", text: "During a quiet week (holidays) sign-in and payments would stop until the project is woken up. Pro ($25/mo) never pauses." });
  if (c.resendPlan === "free" && u.emailsPeakDay >= 70 && !alerts.some((a) => a.service === "Resend" && a.title.startsWith("Busiest email day")))
    alerts.push({ level: u.emailsPeakDay >= 100 ? "upgrade" : "watch", service: "Resend", title: "Close to Resend's 100-emails-a-day cap", text: "Every sign-in sends a code. Past 100 in a day, new logins fail until midnight. Pro ($20/mo) removes the daily cap." });

  const feePer = paystackFeeKobo(PRICE_KOBO);
  const mrr = (u.subscribers * PRICE_KOBO) / 100;
  const fees = (u.subscribers * feePer) / 100;
  const aloc = (u.alocQuestionCalls + u.alocExplainCalls) * c.alocNgnPerCall;
  const costNgnCur = usdCurrent * c.usdNgn, costNgnRec = usdRec * c.usdNgn;
  const net = mrr - fees - aloc - costNgnCur;
  const perSub = (PRICE_KOBO - feePer) / 100;
  if (net < 0) alerts.push({ level: "info", service: "Business", title: "Revenue does not cover running costs yet", text: `You need about ${Math.ceil(costNgnRec / perSub)} paying students to cover the recommended setup (₦${Math.round(costNgnRec).toLocaleString("en-NG")}/mo).` });

  alerts.sort((a, b) => sev[a.level] - sev[b.level]);
  return {
    meters, alerts, overall: meters.reduce<Level>((a, m) => worse(a, m.status), alerts.some((a) => a.level === "upgrade") ? "upgrade" : alerts.some((a) => a.level === "watch") ? "watch" : "ok"),
    current: { render: c.renderPlan, workspace: c.workspace, resend: c.resendPlan, supabase: c.supabasePlan },
    recommended: { render: rRec, workspace: wsRec, resend: resRec, supabase: supRec },
    costUsd: { current: usdCurrent, recommended: usdRec, bandwidthOverage: bwOver },
    costNgn: { current: costNgnCur, recommended: costNgnRec },
    money: { mrrNgn: mrr, feesNgn: fees, alocNgn: aloc, netNgn: net, breakEvenSubscribers: Math.ceil(costNgnRec / perSub), revenueMonthNgn: u.revenueKobo / 100 },
  };
}

// What-if: "if I had N students online at peak, what would it cost?"
export interface SimInput { live: number; mauPerLive: number; payingPct: number; visitsPerMau: number; minutesPerVisit: number }
export const SIM_DEFAULTS: SimInput = { live: 100, mauPerLive: 10, payingPct: 15, visitsPerMau: 12, minutesPerVisit: 35 };

export function simulate(s: SimInput): Usage {
  const mau = Math.round(s.live * s.mauPerLive);
  const subs = Math.round((mau * s.payingPct) / 100);
  const visits = mau * s.visitsPerMau;
  const heartbeats = (visits * s.minutesPerVisit) / 0.75; // one every 45 s
  const emails = mau * 1.4 + subs * 1.3 + mau * 0.1;
  return {
    totalUsers: Math.round(mau * 1.6), liveNow: s.live, peakLive: s.live, mau, subscribers: subs,
    revenueKobo: subs * PRICE_KOBO, feesKobo: subs * paystackFeeKobo(PRICE_KOBO),
    emailsMonth: Math.round(emails), emailsPeakDay: Math.round((emails / 30) * 3),
    apiRequests: Math.round(heartbeats + visits * 12), apiBytes: Math.round(visits * 70_000), pageOpens: visits,
    dbBytes: Math.round(mau * 6 * 1_300 + mau * 600 + 12_000_000), alocQuestionCalls: Math.round(visits * 1.5), alocExplainCalls: Math.round(subs * 8),
    dayOfMonth: 30, daysInMonth: 30,
  };
}
