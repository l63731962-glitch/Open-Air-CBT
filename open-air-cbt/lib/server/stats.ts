import { demoCounters } from "./usage";
import { demoMode } from "./config";
import { sbAdmin } from "./supabase";
import { liveStats } from "./presence";
import { PRICE_KOBO } from "../plan";
import { paystackFeeKobo, type Usage } from "../pricing";

const monthInfo = () => {
  const n = new Date(), y = n.getUTCFullYear(), m = n.getUTCMonth();
  return { n, dayOfMonth: n.getUTCDate(), daysInMonth: new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), start: new Date(Date.UTC(y, m, 1)) };
};

export interface Extra { liveNow: number; inExam: number; peakToday: number; newSignupsMonth: number; paymentsMonth: number }

export async function collect(): Promise<{ usage: Usage; extra: Extra }> {
  const { n, dayOfMonth, daysInMonth, start } = monthInfo();
  const live = await liveStats();

  if (demoMode()) {
    // Sample month so the meters can be previewed locally, plus whatever this dev server counted itself.
    const { sums, max } = demoCounters();
    const add = (k: string, base: number) => base + (sums.get(k) ?? 0);
    const usage: Usage = {
      totalUsers: 340, liveNow: live.live, peakLive: Math.max(max.get("peak_live") ?? 0, 38), mau: 212, subscribers: 18,
      revenueKobo: 22 * PRICE_KOBO, feesKobo: 22 * paystackFeeKobo(PRICE_KOBO),
      emailsMonth: add("emails_sent", 640), emailsPeakDay: 74, apiRequests: add("api_requests", 61_000),
      apiBytes: add("bytes_out", 2_100_000_000), pageOpens: add("page_opens", 6_800), dbBytes: 46_000_000,
      alocQuestionCalls: add("aloc_question_calls", 900), alocExplainCalls: add("aloc_explain_calls", 410), dayOfMonth: Math.max(dayOfMonth, 12), daysInMonth,
    };
    return { usage, extra: { liveNow: live.live, inExam: live.inExam, peakToday: Math.max(max.get("peak_live") ?? 0, live.live), newSignupsMonth: 61, paymentsMonth: 22 } };
  }

  const db = sbAdmin();
  const iso30 = new Date(n.getTime() - 30 * 864e5).toISOString();
  const [rows, size, total, mauQ, subs, pays, signups] = await Promise.all([
    db.from("usage_daily").select("day,key,value").gte("day", start.toISOString().slice(0, 10)),
    db.rpc("db_size_bytes"),
    db.from("profiles").select("id", { count: "exact", head: true }),
    db.from("profiles").select("id", { count: "exact", head: true }).gt("last_seen_at", iso30),
    db.from("profiles").select("id", { count: "exact", head: true }).gt("plan_expires_at", n.toISOString()),
    db.from("payments").select("amount_kobo,fees_kobo").gte("paid_at", start.toISOString()),
    db.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", start.toISOString()),
  ]);
  const sum: Record<string, number> = {}, peakDay: Record<string, number> = {}; let peakMonth = 0, peakToday = 0;
  const today = n.toISOString().slice(0, 10);
  for (const r of (rows.data ?? []) as { day: string; key: string; value: number }[]) {
    const v = Number(r.value);
    sum[r.key] = (sum[r.key] ?? 0) + v;
    if (r.key === "emails_sent") peakDay.e = Math.max(peakDay.e ?? 0, v);
    if (r.key === "peak_live") { peakMonth = Math.max(peakMonth, v); if (r.day === today) peakToday = v; }
  }
  const payRows = (pays.data ?? []) as { amount_kobo: number; fees_kobo: number | null }[];
  const usage: Usage = {
    totalUsers: total.count ?? 0, liveNow: live.live, peakLive: Math.max(peakMonth, live.live), mau: mauQ.count ?? 0, subscribers: subs.count ?? 0,
    revenueKobo: payRows.reduce((a, r) => a + r.amount_kobo, 0), feesKobo: payRows.reduce((a, r) => a + (r.fees_kobo ?? paystackFeeKobo(r.amount_kobo)), 0),
    emailsMonth: sum.emails_sent ?? 0, emailsPeakDay: peakDay.e ?? 0, apiRequests: sum.api_requests ?? 0, apiBytes: sum.bytes_out ?? 0,
    pageOpens: sum.page_opens ?? 0, dbBytes: Number(size.data ?? 0), alocQuestionCalls: sum.aloc_question_calls ?? 0, alocExplainCalls: sum.aloc_explain_calls ?? 0,
    dayOfMonth, daysInMonth,
  };
  return { usage, extra: { liveNow: live.live, inExam: live.inExam, peakToday: Math.max(peakToday, live.live), newSignupsMonth: signups.count ?? 0, paymentsMonth: payRows.length } };
}

export async function recentPayments(limit = 8) {
  if (demoMode()) return [
    { reference: "oac_demo_3f2a", email: "ada.o***@gmail.com", amountNgn: 4500, feeNgn: 167.5, paidAt: new Date(Date.now() - 36e5).toISOString() },
    { reference: "oac_demo_91bc", email: "tunde.a***@yahoo.com", amountNgn: 4500, feeNgn: 167.5, paidAt: new Date(Date.now() - 5 * 36e5).toISOString() },
  ];
  const { data } = await sbAdmin().from("payments").select("reference,amount_kobo,fees_kobo,paid_at,profiles(email)").order("paid_at", { ascending: false }).limit(limit);
  const mask = (e?: string) => (e ? e.replace(/^(.{1,4}).*(@.*)$/, "$1***$2") : "unknown");
  return ((data ?? []) as any[]).map((r) => ({ reference: r.reference, email: mask(r.profiles?.email), amountNgn: r.amount_kobo / 100, feeNgn: (r.fees_kobo ?? paystackFeeKobo(r.amount_kobo)) / 100, paidAt: r.paid_at }));
}
