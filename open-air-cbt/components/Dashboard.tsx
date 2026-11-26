"use client";
import { motion } from "framer-motion";
import { BookOpenCheck, Crown, Flame, GraduationCap, Loader2, Lock, LogOut, Play, RotateCcw, ShieldCheck, Sparkles, Target, WifiOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ScoreRing, Sparkline } from "./Charts";
import ThemeToggle from "./ThemeToggle";
import { useMe } from "./useMe";
import { useOnline } from "./useOnline";
import { del, get, set } from "@/lib/db";
import { LETTERS, SUBJECTS, TOPICS, YEARS, newId, streakOf, subjectLabel } from "@/lib/exam";
import { syncPending } from "@/lib/sync";
import type { ExamResult, ExamType, Mode, Question, Session } from "@/lib/types";

const JAMB = "#059669", WAEC = "#2563EB";
const MODES: { id: Mode; title: string; sub: string; icon: typeof Target }[] = [
  { id: "jamb", title: "JAMB UTME mock", sub: "English + 3 subjects, 2 hours, scored out of 400", icon: GraduationCap },
  { id: "waec", title: "WAEC subject practice", sub: "One subject, any year, scored in percent with a grade", icon: BookOpenCheck },
  { id: "topic", title: "Topic drill", sub: "Short, targeted sets on a single syllabus topic", icon: Target },
];
class ApiError extends Error { constructor(m: string, public code?: string) { super(m); } }
interface Plan { mode: Mode; type: ExamType; subjects: string[]; topic?: string; year?: string; count: number }

export default function Dashboard() {
  const router = useRouter();
  const online = useOnline();
  const { me } = useMe();
  const isPro = me?.isPro ?? true; // optimistic until loaded; the server enforces the real rule
  const [mode, setMode] = useState<Mode>("jamb");
  const [examType, setExamType] = useState<ExamType>("utme");
  const [picked, setPicked] = useState<string[]>(["mathematics", "physics", "chemistry"]);
  const [single, setSingle] = useState("mathematics");
  const [year, setYear] = useState("");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(40);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ text: string; upgrade?: boolean } | null>(null);
  const [results, setResults] = useState<ExamResult[]>([]);
  const [remote, setRemote] = useState<{ id: string; finishedAt: number; percent: number }[]>([]);
  const [active, setActive] = useState<Session | null>(null);

  useEffect(() => {
    get<ExamResult[]>("results").then((r) => setResults(r ?? []));
    get<Session>("session").then((s) => setActive(s ?? null));
    if (navigator.onLine) fetch("/api/results").then((r) => (r.ok ? r.json() : null)).then((j) => j && setRemote(j.results)).catch(() => {});
  }, []);
  useEffect(() => { if (me && !me.isPro) setCount((c) => Math.min(c, 10)); }, [me]);

  const type: ExamType = mode === "jamb" ? "utme" : mode === "waec" ? "waec" : examType;
  const accent = type === "utme" ? JAMB : WAEC;
  const all = useMemo(() => {
    const local = new Set(results.map((r) => r.id));
    return [...results.map((r) => ({ id: r.id, finishedAt: r.finishedAt, percent: r.percent })), ...remote.filter((r) => !local.has(r.id))].sort((a, b) => b.finishedAt - a.finishedAt);
  }, [results, remote]);
  const recent = useMemo(() => all.slice(0, 8).reverse().map((r) => r.percent), [all]);
  const readiness = useMemo(() => (all.length ? Math.round(all.slice(0, 5).reduce((a, r) => a + r.percent, 0) / Math.min(5, all.length)) : 0), [all]);
  const streak = useMemo(() => streakOf(all), [all]);

  // Weakest topic across the tests taken on this device (needs 3+ questions of evidence).
  const weakest = useMemo(() => {
    const agg: Record<string, { c: number; t: number }> = {};
    for (const r of results) for (const [k, v] of Object.entries(r.topics)) { const a = (agg[k] ??= { c: 0, t: 0 }); a.c += v.correct; a.t += v.total; }
    const list = Object.entries(agg).filter(([, v]) => v.t >= 3).map(([k, v]) => ({ k, pct: (v.c / v.t) * 100 })).sort((a, b) => a.pct - b.pct);
    const w = list[0];
    if (!w || w.pct >= 85) return null;
    const [label, t] = w.k.split("::");
    const subject = SUBJECTS.find((s) => s.label === label);
    return subject ? { slug: subject.slug, label, topic: t, pct: Math.round(w.pct) } : null;
  }, [results]);

  const chooseMode = (m: Mode) => { setMode(m); setError(null); setCount(m === "topic" ? 20 : 40); if (m === "waec") setExamType("waec"); };
  const toggleSubject = (slug: string) => setPicked((p) => (p.includes(slug) ? p.filter((x) => x !== slug) : p.length < 3 ? [...p, slug] : p));

  const subjects = mode === "jamb" ? ["english", ...picked] : [single];
  const perSubject = (s: string) => (mode === "jamb" ? (s === "english" ? 60 : 40) : count);
  const totalQs = subjects.reduce((a, s) => a + perSubject(s), 0);
  const durationSec = mode === "jamb" ? 7200 : totalQs * 60;
  const locked = !isPro && mode === "jamb";
  const ready = mode === "jamb" ? picked.length === 3 : true;

  async function start(o?: Plan) {
    const plan: Plan = o ?? { mode, type, subjects, topic: mode === "jamb" ? undefined : topic, year, count };
    setError(null);
    if (!online) { setError({ text: "You're offline. Connect once to download the questions, then the whole exam works without a network." }); return; }
    setLoading(true);
    try {
      const batches = await Promise.all(plan.subjects.map(async (subject) => {
        const n = plan.mode === "jamb" ? (subject === "english" ? 60 : 40) : plan.count;
        const q = new URLSearchParams({ examType: plan.type, subject, limit: String(n), mode: plan.mode });
        if (plan.year) q.set("year", plan.year);
        if (plan.topic) q.set("topic", plan.topic);
        const r = await fetch(`/api/questions?${q}`);
        if (r.status === 401) { window.location.href = "/login"; throw new ApiError("Please sign in again."); }
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new ApiError(j.error ?? "Could not load questions", j.code);
        return j as { source: "aloc" | "mock"; questions: Question[] };
      }));
      const questions = batches.flatMap((b) => b.questions);
      if (!questions.length) throw new ApiError("No questions matched. Try another year or topic.");
      const dur = plan.mode === "jamb" ? 7200 : questions.length * 60;
      const session: Session = {
        id: newId(), mode: plan.mode, examType: plan.type, subjects: plan.subjects, questions, answers: {}, flagged: {}, current: 0,
        startedAt: Date.now(), endsAt: Date.now() + dur * 1000, remaining: dur, durationSec: dur, source: batches.some((b) => b.source === "mock") ? "mock" : "aloc",
      };
      await set("session", session);
      router.push("/exam");
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setError({ text: e instanceof Error ? e.message : "Something went wrong. Try again.", upgrade: code === "pro_required" || code === "free_limit" });
      setLoading(false);
    }
  }

  async function logout() {
    await syncPending();
    const left = ((await get<ExamResult[]>("results")) ?? []).some((r) => !r.synced);
    if (!left) await Promise.all([del("results"), del("session"), del("me"), del("owner")]); // keep unsynced work; clean up otherwise (shared devices)
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/login";
  }

  const chip = (on: boolean) => `rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${on ? "text-white" : "border-slate-200 bg-white/70 hover:bg-white dark:border-slate-700 dark:bg-slate-800/60"}`;
  const until = me?.expiresAt ? new Date(me.expiresAt).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : null;

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-2xl font-display text-lg font-extrabold text-white" style={{ background: `linear-gradient(135deg, ${JAMB}, ${WAEC})` }}>O</div>
          <span className="font-display text-xl font-extrabold tracking-tight">OPEN AIR CBT</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!online && <span className="flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-800"><WifiOff size={14} /> Offline</span>}
          {me && (isPro
            ? <Link href="/billing" className="flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800"><Crown size={14} /> {me.isAdmin ? "Owner" : `Pro${until ? " until " + until : ""}`}</Link>
            : <Link href="/billing" className="btn !py-1.5 text-white" style={{ background: JAMB }}><Crown size={15} /> Go Pro ₦{me.price.toLocaleString("en-NG")}/mo</Link>)}
          {me?.isAdmin && <Link href="/admin" className="btn btn-ghost !px-3 !py-1.5" aria-label="Owner dashboard" title="Owner dashboard"><ShieldCheck size={18} /></Link>}
          <ThemeToggle />
          {me && <button onClick={logout} className="btn btn-ghost !px-3" aria-label="Sign out" title={`Sign out ${me.email}`}><LogOut size={18} /></button>}
        </div>
      </header>

      <section className="mt-10">
        <h1 className="font-display text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">Practise the exam,<br />not the network.</h1>
        <p className="mt-3 max-w-xl text-slate-600 dark:text-slate-300">Timed JAMB and WAEC tests that keep running if your data drops. Answers save on your device, and results sync when you reconnect.</p>
      </section>

      {active && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="glass mt-6 flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="font-display font-bold">Unfinished {active.mode === "jamb" ? "JAMB mock" : "practice test"}</p>
            <p className="text-sm text-slate-600 dark:text-slate-300">{Object.keys(active.answers).length} of {active.questions.length} answered</p>
          </div>
          <button className="btn text-white" style={{ background: active.examType === "utme" ? JAMB : WAEC }} onClick={() => router.push("/exam")}><RotateCcw size={16} /> Resume exam</button>
        </motion.div>
      )}

      <section className="mt-8 grid gap-4 md:grid-cols-3" aria-label="Your progress">
        <div className="glass flex items-center gap-4 p-5">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-orange-100 text-orange-600 dark:bg-orange-500/15"><Flame size={28} /></div>
          <div>
            <p className="font-display text-3xl font-extrabold">{streak}<span className="ml-1 text-base font-semibold text-slate-500">{streak === 1 ? "day" : "days"}</span></p>
            <p className="text-sm text-slate-600 dark:text-slate-300">{streak ? "Study streak" : "Finish a test today to start a streak"}</p>
          </div>
        </div>
        <div className="glass flex items-center gap-4 p-5">
          <ScoreRing value={readiness} size={84} stroke={9} color={readiness >= 60 ? JAMB : WAEC}><span className="font-display text-lg font-extrabold">{readiness}</span></ScoreRing>
          <div>
            <p className="font-display font-bold">Readiness score</p>
            <p className="text-sm text-slate-600 dark:text-slate-300">{all.length ? "Average of your last 5 tests" : "Appears after your first test"}</p>
          </div>
        </div>
        <div className="glass p-5">
          <p className="font-display font-bold">Recent performance</p>
          <div className="mt-1 flex items-end justify-between">
            <Sparkline data={recent} color={accent} />
            {all[0] && <span className="font-display text-2xl font-extrabold">{Math.round(all[0].percent)}%</span>}
          </div>
        </div>
      </section>

      {weakest && (
        <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="glass mt-4 flex flex-wrap items-center justify-between gap-3 p-4" aria-label="Smart drill">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-violet-100 text-violet-700 dark:bg-violet-500/15"><Sparkles size={22} /></div>
            <div><p className="font-display font-bold">Smart drill: {weakest.topic}</p><p className="text-sm text-slate-600 dark:text-slate-300">{weakest.label}, your weakest topic at {weakest.pct}% correct. Ten focused questions.</p></div>
          </div>
          <button disabled={loading} className="btn text-white" style={{ background: "#7C3AED" }} onClick={() => start({ mode: "topic", type: "utme", subjects: [weakest.slug], topic: weakest.topic, count: 10 })}><Play size={16} /> Drill it</button>
        </motion.section>
      )}

      <section className="mt-10" aria-label="Exam mode">
        <h2 className="font-display text-2xl font-bold">Choose how to practise</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3" role="radiogroup">
          {MODES.map((m) => {
            const on = mode === m.id;
            const c = m.id === "jamb" ? JAMB : m.id === "waec" ? WAEC : accent;
            return (
              <motion.button key={m.id} role="radio" aria-checked={on} whileHover={{ y: -3 }} whileTap={{ scale: 0.98 }} onClick={() => chooseMode(m.id)}
                className="glass relative flex flex-col items-start p-5 text-left transition" style={on ? { boxShadow: `0 0 0 2px ${c}, 0 14px 40px -14px ${c}99` } : undefined}>
                {!isPro && m.id === "jamb" && <span className="absolute right-4 top-4 flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900"><Lock size={11} /> PRO</span>}
                <div className="grid h-11 w-11 place-items-center rounded-2xl text-white" style={{ background: m.id === "topic" ? "#334155" : c }}><m.icon size={22} /></div>
                <p className="mt-4 font-display text-lg font-bold">{m.title}</p>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{m.sub}</p>
              </motion.button>
            );
          })}
        </div>
      </section>

      <section className="glass mt-6 p-6" aria-label="Exam builder">
        <h2 className="font-display text-2xl font-bold">Build your exam</h2>
        <div className="mt-5 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            {mode === "topic" && (
              <fieldset>
                <legend className="mb-2 text-sm font-semibold">Exam body</legend>
                <div className="flex gap-2">
                  {(["utme", "waec"] as ExamType[]).map((t) => (
                    <button key={t} onClick={() => setExamType(t)} className={chip(examType === t)} style={examType === t ? { background: t === "utme" ? JAMB : WAEC, borderColor: "transparent" } : undefined}>{t === "utme" ? "JAMB" : "WAEC"}</button>
                  ))}
                </div>
              </fieldset>
            )}
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">{mode === "jamb" ? `Subjects (Use of English plus 3 more, ${picked.length}/3 chosen)` : "Subject"}</legend>
              <div className="flex flex-wrap gap-2">
                {mode === "jamb" && <span className={chip(true)} style={{ background: accent, borderColor: "transparent" }}>Use of English</span>}
                {SUBJECTS.filter((s) => mode !== "jamb" || s.slug !== "english").map((s) => {
                  const on = mode === "jamb" ? picked.includes(s.slug) : single === s.slug;
                  return <button key={s.slug} aria-pressed={on} onClick={() => (mode === "jamb" ? toggleSubject(s.slug) : setSingle(s.slug))} className={chip(on)} style={on ? { background: accent, borderColor: "transparent" } : undefined}>{s.label}</button>;
                })}
              </div>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-semibold">Exam year
                <select value={year} onChange={(e) => setYear(e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 bg-white/80 px-3 py-2.5 font-normal dark:border-slate-700 dark:bg-slate-800/70">
                  <option value="">Any year (1988 to 2025)</option>
                  {YEARS.map((y) => <option key={y}>{y}</option>)}
                </select>
              </label>
              {mode !== "jamb" && (
                <label className="block text-sm font-semibold">Syllabus topic
                  <input list="topics" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="All topics" className="mt-2 w-full rounded-2xl border border-slate-200 bg-white/80 px-3 py-2.5 font-normal dark:border-slate-700 dark:bg-slate-800/70" />
                  <datalist id="topics">{(TOPICS[single] ?? []).map((t) => <option key={t} value={t} />)}</datalist>
                </label>
              )}
              {mode !== "jamb" && (
                <label className="block text-sm font-semibold">Number of questions
                  <select value={count} onChange={(e) => setCount(Number(e.target.value))} className="mt-2 w-full rounded-2xl border border-slate-200 bg-white/80 px-3 py-2.5 font-normal dark:border-slate-700 dark:bg-slate-800/70">
                    {(isPro ? [10, 20, 30, 40, 50, 60] : [5, 10]).map((n) => <option key={n} value={n}>{n} questions</option>)}
                  </select>
                </label>
              )}
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-3xl p-5" style={{ background: accent + "14" }}>
            <div>
              <p className="font-display text-lg font-bold">Your exam</p>
              <ul className="mt-3 space-y-1.5 text-sm text-slate-700 dark:text-slate-200">
                <li>{type === "utme" ? "JAMB UTME" : "WAEC WASSCE"}</li>
                <li>{subjects.map(subjectLabel).join(", ")}</li>
                <li>{mode === "jamb" ? `${totalQs} questions` : `${count} questions`} in {Math.round(durationSec / 60)} minutes</li>
                <li>{year ? `Year ${year}` : "Questions from any year"}{topic && mode !== "jamb" ? `, ${topic}` : ""}</li>
              </ul>
              <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">Shortcuts in the exam: {LETTERS.join(" ")} to answer, N and P to move, F to flag, S to submit.</p>
              {me && !me.isPro && me.freeTestsLeft !== null && <p className="mt-3 rounded-xl bg-white/70 p-2.5 text-xs font-medium dark:bg-slate-800/60">Free plan: {me.freeTestsLeft} test{me.freeTestsLeft === 1 ? "" : "s"} left today.</p>}
            </div>
            <div className="mt-5">
              {error && (
                <div role="alert" className="mb-3 rounded-xl bg-red-100 p-3 text-sm text-red-800">
                  {error.text}{error.upgrade && <> <Link href="/billing" className="font-bold underline">See Pro (₦4,500/month)</Link></>}
                </div>
              )}
              {locked ? (
                <Link href="/billing" className="btn w-full py-3.5 text-base text-white" style={{ background: accent }}><Lock size={18} /> Unlock the JAMB mock with Pro</Link>
              ) : (
                <button disabled={!ready || loading} onClick={() => start()} className="btn w-full py-3.5 text-base text-white disabled:opacity-50" style={{ background: accent }}>
                  {loading ? <><Loader2 className="animate-spin" size={18} /> Loading questions</> : <><Play size={18} /> Start exam</>}
                </button>
              )}
              {!ready && !locked && <p className="mt-2 text-center text-xs text-slate-600 dark:text-slate-400">Pick 3 more subjects to start the mock.</p>}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
