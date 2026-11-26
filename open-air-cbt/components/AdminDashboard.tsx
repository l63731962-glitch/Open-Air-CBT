"use client";
import { AlertTriangle, ArrowLeft, CircleCheck, Info, Siren } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Sparkline } from "./Charts";
import Gauge, { COLOR } from "./Gauge";
import ThemeToggle from "./ThemeToggle";
import { fmt, naira, nairaK, usd } from "@/lib/format";
import { PRICE_KOBO } from "@/lib/plan";
import { evaluate, RENDER_PLANS, RESEND_PLANS, SIM_DEFAULTS, SUPABASE_PLANS, simulate, WORKSPACES, type Config, type Evaluation, type Level, type SimInput, type Usage } from "@/lib/pricing";

interface Stats {
  usage: Usage; config: Config; pricingAsOf: string; generatedAt: number;
  extra: { liveNow: number; inExam: number; peakToday: number; newSignupsMonth: number; paymentsMonth: number };
  payments: { reference: string; email: string; amountNgn: number; feeNgn: number; paidAt: string }[];
}
const LEVEL = { ok: { t: "All good", c: "bg-emerald-100 text-emerald-800" }, watch: { t: "Keep an eye on it", c: "bg-amber-100 text-amber-900" }, upgrade: { t: "Upgrade needed", c: "bg-red-100 text-red-800" } } as const;
const gaugeVal = (m: Evaluation["meters"][number]) => `${fmt(m.used)}${m.unit === "GB" || m.unit === "MB" ? " " + m.unit : ""}`;

export default function AdminDashboard() {
  const [s, setS] = useState<Stats | null>(null);
  const [live, setLive] = useState<{ live: number; inExam: number } | null>(null);
  const [hist, setHist] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [rate, setRate] = useState<number | null>(null);
  const [sim, setSim] = useState<SimInput>(SIM_DEFAULTS);

  useEffect(() => {
    let on = true;
    const load = async () => { try { const r = await fetch("/api/admin/stats", { cache: "no-store" }); if (!r.ok) throw new Error(); const j = (await r.json()) as Stats; if (on) { setS(j); setError(""); } } catch { if (on) setError("Couldn't refresh the usage numbers. Retrying."); } };
    load(); const id = setInterval(load, 60_000);
    return () => { on = false; clearInterval(id); };
  }, []);
  useEffect(() => {
    let on = true;
    const poll = async () => { try { const r = await fetch("/api/admin/live", { cache: "no-store" }); if (!r.ok) return; const j = await r.json(); if (on) { setLive(j); setHist((h) => [...h.slice(-29), j.live]); } } catch { /* keep last value */ } };
    poll(); const id = setInterval(poll, 5000);
    return () => { on = false; clearInterval(id); };
  }, []);

  const cfg = useMemo(() => (s ? { ...s.config, usdNgn: rate ?? s.config.usdNgn } : null), [s, rate]);
  const ev = useMemo(() => (s && cfg ? evaluate(s.usage, cfg) : null), [s, cfg]);
  const simUsage = useMemo(() => simulate(sim), [sim]);
  const simEv = useMemo(() => (cfg ? evaluate(simUsage, cfg) : null), [simUsage, cfg]);
  // Same month of usage, measured against the plans we would recommend (does the upgraded setup fit?)
  const simRec = useMemo(() => (cfg && simEv ? evaluate(simUsage, { ...cfg, renderPlan: simEv.recommended.render, workspace: simEv.recommended.workspace, resendPlan: simEv.recommended.resend, supabasePlan: simEv.recommended.supabase }) : null), [simUsage, cfg, simEv]);

  if (!s || !ev || !cfg || !simEv || !simRec) return <main className="grid min-h-screen place-items-center text-slate-500">{error || "Loading the owner dashboard…"}</main>;
  const liveNow = live?.live ?? s.extra.liveNow, inExam = live?.inExam ?? s.extra.inExam;
  const o = LEVEL[ev.overall];
  const rows = [
    { n: "Render server", cur: RENDER_PLANS[ev.current.render], rec: RENDER_PLANS[ev.recommended.render] },
    { n: "Render workspace", cur: { label: ev.current.workspace === "hobby" ? "Hobby" : "Pro", usd: WORKSPACES[ev.current.workspace].usd }, rec: { label: ev.recommended.workspace === "hobby" ? "Hobby" : "Pro", usd: WORKSPACES[ev.recommended.workspace].usd } },
    { n: "Resend (email)", cur: RESEND_PLANS[ev.current.resend], rec: RESEND_PLANS[ev.recommended.resend] },
    { n: "Supabase (database)", cur: SUPABASE_PLANS[ev.current.supabase], rec: SUPABASE_PLANS[ev.recommended.supabase] },
  ];
  const slider = (label: string, key: keyof SimInput, min: number, max: number, step: number, unit = "") => (
    <label className="block text-sm font-semibold">{label}: <span className="text-emerald-700 dark:text-emerald-400">{fmt(sim[key])}{unit}</span>
      <input type="range" min={min} max={max} step={step} value={sim[key]} onChange={(e) => setSim({ ...sim, [key]: Number(e.target.value) })} className="mt-2 w-full accent-emerald-600" />
    </label>
  );

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><Link href="/" className="btn btn-ghost !py-1.5"><ArrowLeft size={16} /> Back to the app</Link></div>
        <div className="flex items-center gap-3 text-xs text-slate-500"><span>Updated {new Date(s.generatedAt).toLocaleTimeString("en-NG")}</span><ThemeToggle /></div>
      </header>
      <h1 className="mt-6 font-display text-4xl font-extrabold tracking-tight">Owner dashboard</h1>
      <p className="mt-1 text-slate-600 dark:text-slate-300">Visible only to you. Live students, money, and a running-cost meter for Render, Resend and Supabase.</p>
      {error && <p role="alert" className="mt-3 rounded-xl bg-amber-100 p-3 text-sm text-amber-900">{error}</p>}

      <section className="mt-6 grid gap-4 lg:grid-cols-[1.2fr_1fr_1fr]" aria-label="Live users">
        <div className="glass p-6">
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-600 dark:text-slate-300"><span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-70" /><span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-600" /></span> Live right now</p>
          <p className="mt-2 font-display text-7xl font-extrabold leading-none" aria-live="polite">{liveNow}</p>
          <p className="mt-1 text-lg font-semibold">{liveNow === 1 ? "live user" : "live users"}</p>
          <p className="mt-1 text-xs text-slate-500">Each student counts once, even on two devices. Your own visits to this page are not counted.</p>
          <div className="mt-3"><Sparkline data={hist} max={Math.max(5, ...hist)} w={300} h={56} color="#059669" empty="Collecting live readings…" /></div>
        </div>
        <div className="glass grid grid-cols-2 gap-3 p-6 lg:grid-cols-1">
          <div><p className="text-sm text-slate-500">Taking an exam now</p><p className="font-display text-3xl font-extrabold">{inExam}</p></div>
          <div><p className="text-sm text-slate-500">Peak today</p><p className="font-display text-3xl font-extrabold">{Math.max(s.extra.peakToday, liveNow)}</p></div>
          <div><p className="text-sm text-slate-500">Peak this month</p><p className="font-display text-3xl font-extrabold">{Math.max(s.usage.peakLive, liveNow)}</p></div>
          <div><p className="text-sm text-slate-500">Active this month</p><p className="font-display text-3xl font-extrabold">{fmt(s.usage.mau)}</p></div>
        </div>
        <div className="glass grid grid-cols-2 gap-3 p-6 lg:grid-cols-1">
          <div><p className="text-sm text-slate-500">Paying students</p><p className="font-display text-3xl font-extrabold">{s.usage.subscribers}</p></div>
          <div><p className="text-sm text-slate-500">Monthly recurring</p><p className="font-display text-3xl font-extrabold">{naira(ev.money.mrrNgn)}</p></div>
          <div><p className="text-sm text-slate-500">Received this month</p><p className="font-display text-3xl font-extrabold">{nairaK(s.usage.revenueKobo)}</p></div>
          <div><p className="text-sm text-slate-500">Net after costs</p><p className="font-display text-3xl font-extrabold" style={{ color: ev.money.netNgn >= 0 ? COLOR.ok : COLOR.upgrade }}>{naira(ev.money.netNgn)}</p></div>
        </div>
      </section>

      <section className="mt-10" aria-label="Cost meter">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-2xl font-bold">Running-cost meter</h2>
          <span className={`rounded-full px-3 py-1 text-sm font-bold ${o.c}`}>{o.t}</span>
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Needles show how close each service is to its plan limit, based on this month&apos;s real usage and where it is heading by month end.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ev.meters.map((m) => <Gauge key={m.id} pct={m.projPct} status={m.status} title={`${m.service}: ${m.label}`} value={gaugeVal(m)} sub={`of ${fmt(m.limit)} ${m.unit}. On pace for ${fmt(m.projected)}`} />)}
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="glass p-6">
            <h3 className="font-display text-lg font-bold">Warnings</h3>
            {ev.alerts.length === 0 ? <p className="mt-3 flex items-center gap-2 text-emerald-700"><CircleCheck size={18} /> Nothing needs upgrading. Every service is comfortably inside its plan.</p> : (
              <ul className="mt-3 space-y-3">
                {ev.alerts.map((a, i) => {
                  const Icon = a.level === "upgrade" ? Siren : a.level === "watch" ? AlertTriangle : Info;
                  const col = a.level === "upgrade" ? COLOR.upgrade : a.level === "watch" ? COLOR.watch : "#64748b";
                  return <li key={i} className="flex gap-3 rounded-2xl border-l-4 bg-white/60 p-3 dark:bg-slate-800/50" style={{ borderColor: col }}><Icon size={20} style={{ color: col }} className="mt-0.5 shrink-0" /><div><p className="text-sm font-bold">{a.title}</p><p className="text-sm text-slate-600 dark:text-slate-300">{a.text}</p></div></li>;
                })}
              </ul>
            )}
          </div>
          <div className="glass p-6">
            <h3 className="font-display text-lg font-bold">What you pay</h3>
            <table className="mt-3 w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500"><th className="pb-2">Service</th><th>Now</th><th>Recommended</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.n} className="border-t border-slate-200 dark:border-slate-700"><td className="py-2">{r.n}</td><td>{r.cur.label} ({usd(r.cur.usd)})</td><td className={r.rec.label !== r.cur.label ? "font-bold text-amber-700 dark:text-amber-400" : ""}>{r.rec.label} ({usd(r.rec.usd)})</td></tr>)}
                {ev.costUsd.bandwidthOverage > 0 && <tr className="border-t border-slate-200 dark:border-slate-700"><td className="py-2">Extra bandwidth</td><td colSpan={2}>{usd(ev.costUsd.bandwidthOverage)} this month</td></tr>}
                <tr className="border-t-2 border-slate-300 font-bold dark:border-slate-600"><td className="py-2">Total per month</td><td>{usd(ev.costUsd.current)} ({naira(ev.costNgn.current)})</td><td>{usd(ev.costUsd.recommended)} ({naira(ev.costNgn.recommended)})</td></tr>
              </tbody>
            </table>
            <label className="mt-4 block text-xs text-slate-500">Exchange rate (₦ per $1): <input type="number" min={1} value={rate ?? s.config.usdNgn} onChange={(e) => setRate(Number(e.target.value) || null)} className="ml-1 w-24 rounded-lg border border-slate-300 bg-white/80 px-2 py-1 dark:border-slate-600 dark:bg-slate-800" /></label>
            <p className="mt-2 text-xs text-slate-500">Also this month: Paystack fees {naira(ev.money.feesNgn)} (₦167.50 on each ₦4,500), ALOC calls {fmt(s.usage.alocQuestionCalls)} question + {fmt(s.usage.alocExplainCalls)} explanation.</p>
          </div>
        </div>
      </section>

      <section className="glass mt-10 p-6" aria-label="What-if calculator">
        <h2 className="font-display text-2xl font-bold">What if I had more students?</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Slide to a number of students online at the same time and see which plans you&apos;d need and whether the money works.</p>
        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_1.4fr]">
          <div className="space-y-5">
            {slider("Students online at the same time", "live", 1, 2000, 1)}
            {slider("Active students per online student", "mauPerLive", 3, 30, 1, "×")}
            {slider("Students who pay", "payingPct", 1, 50, 1, "%")}
            {slider("Visits per student per month", "visitsPerMau", 2, 40, 1)}
            <p className="rounded-2xl bg-slate-100 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">That is about <b>{fmt(simUsage.mau)}</b> active students a month, <b>{fmt(simUsage.subscribers)}</b> paying ({naira(simEv.money.mrrNgn)}/month at ₦{fmt(PRICE_KOBO / 100)} each). Estimates use typical habits; the real meters above use your actual data.</p>
          </div>
          <div>
            <p className="mb-2 text-xs text-slate-500">Bars show use of the <b>recommended</b> plans. A red tag means your current plan would not cope.</p>
            <ul className="space-y-2">
              {simRec.meters.map((m) => {
                const now = simEv.meters.find((x) => x.id === m.id);
                return (
                  <li key={m.id} className="flex items-center gap-3 text-sm">
                    <span className="w-44 shrink-0 truncate">{m.service}: {m.label}</span>
                    <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, m.projPct)}%`, background: COLOR[m.status as Level] }} /></span>
                    <span className="w-28 shrink-0 text-right text-xs tabular-nums">{Math.round(m.projPct)}%{now && now.status === "upgrade" && <span className="ml-1.5 rounded-full bg-red-100 px-1.5 py-0.5 font-bold text-red-800">upgrade</span>}</span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl bg-slate-100 p-4 dark:bg-slate-800"><p className="text-xs text-slate-500">You would need</p><p className="mt-1 text-sm font-bold">Render {RENDER_PLANS[simEv.recommended.render].label}, Resend {RESEND_PLANS[simEv.recommended.resend].label}, Supabase {SUPABASE_PLANS[simEv.recommended.supabase].label}</p></div>
              <div className="rounded-2xl bg-slate-100 p-4 dark:bg-slate-800"><p className="text-xs text-slate-500">Running cost</p><p className="mt-1 font-display text-xl font-extrabold">{naira(simEv.costNgn.recommended)}</p><p className="text-xs text-slate-500">{usd(simEv.costUsd.recommended)} per month</p></div>
              <div className="rounded-2xl p-4" style={{ background: (simEv.money.mrrNgn - simEv.money.feesNgn - simEv.costNgn.recommended >= 0 ? COLOR.ok : COLOR.upgrade) + "1A" }}><p className="text-xs text-slate-500">Profit per month</p><p className="mt-1 font-display text-xl font-extrabold" style={{ color: simEv.money.mrrNgn - simEv.money.feesNgn - simEv.costNgn.recommended >= 0 ? COLOR.ok : COLOR.upgrade }}>{naira(simEv.money.mrrNgn - simEv.money.feesNgn - simEv.costNgn.recommended)}</p><p className="text-xs text-slate-500">after Paystack fees</p></div>
            </div>
          </div>
        </div>
      </section>

      {s.payments.length > 0 && (
        <section className="glass mt-10 p-6" aria-label="Recent payments">
          <h2 className="font-display text-xl font-bold">Recent payments</h2>
          <ul className="mt-3 divide-y divide-slate-200 text-sm dark:divide-slate-700">
            {s.payments.map((p) => <li key={p.reference} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><span>{p.email} <span className="ml-2 font-mono text-xs text-slate-500">{p.reference}</span></span><span>{new Date(p.paidAt).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · <b>{naira(p.amountNgn)}</b> <span className="text-xs text-slate-500">(fee {naira(p.feeNgn)})</span></span></li>)}
          </ul>
        </section>
      )}
      <p className="mt-8 text-xs text-slate-500">Provider prices checked {s.pricingAsOf}; they change, so confirm on each provider&apos;s pricing page before upgrading. Server capacity and bandwidth are estimates. Plans are read from RENDER_PLAN, RENDER_WORKSPACE, RESEND_PLAN and SUPABASE_PLAN, so update those when you upgrade.</p>
    </main>
  );
}
