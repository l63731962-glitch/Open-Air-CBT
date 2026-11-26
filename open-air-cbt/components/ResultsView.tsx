"use client";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Check, Cloud, CloudOff, Flag, Lightbulb, Loader2, Lock, RotateCcw, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ScoreRing } from "./Charts";
import RichText from "./RichText";
import ThemeToggle from "./ThemeToggle";
import { get, set } from "@/lib/db";
import { LETTERS, formatTime, newId, subjectLabel, waecGrade } from "@/lib/exam";
import type { ExamResult, Explanation, Session } from "@/lib/types";

type ExState = Explanation | "loading" | "error" | "offline" | "pro";
type Filter = "all" | "correct" | "incorrect" | "flagged";

export default function ResultsView({ id }: { id?: string | null }) {
  const [r, setR] = useState<ExamResult | null | undefined>(undefined);
  const [filter, setFilter] = useState<Filter>("all");
  const [ex, setEx] = useState<Record<string, ExState>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    get<ExamResult[]>("results").then((all) => setR(all?.find((x) => x.id === id) ?? all?.[0] ?? null));
  }, [id]);

  useEffect(() => window.scrollTo(0, 0), []);

  const accent = r?.examType === "utme" ? "#059669" : "#2563EB";

  useEffect(() => {
    if (r && r.percent >= 70) {
      import("canvas-confetti").then((m) => {
        const fire = (o: object) => m.default({ particleCount: 90, spread: 70, colors: ["#059669", "#2563EB", "#FBBF24", "#ffffff"], ...o });
        fire({ origin: { x: 0.2, y: 0.7 }, angle: 60 }); fire({ origin: { x: 0.8, y: 0.7 }, angle: 120 });
      }).catch(() => { /* offline: the confetti chunk may not be cached, skip the celebration */ });
    }
  }, [r]);

  const topics = useMemo(() => Object.entries(r?.topics ?? {})
    .map(([k, v]) => ({ subject: k.split("::")[0], topic: k.split("::")[1], ...v, pct: (v.correct / v.total) * 100 }))
    .sort((a, b) => a.pct - b.pct), [r]);

  if (r === undefined) return null;
  if (r === null) return (
    <main className="grid min-h-screen place-items-center p-6 text-center">
      <div><p className="font-display text-2xl font-bold">No results yet</p><Link href="/" className="btn mt-4 text-white" style={{ background: "#059669" }}>Start an exam</Link></div>
    </main>
  );

  const jamb = r.mode === "jamb";
  const list = r.questions.map((q, i) => ({ q, i })).filter(({ q }) => {
    const ok = r.answers[q.id] === q.answer;
    return filter === "all" || (filter === "correct" && ok) || (filter === "incorrect" && !ok) || (filter === "flagged" && r.flagged[q.id]);
  });
  const counts = { all: r.questions.length, correct: r.questions.filter((q) => r.answers[q.id] === q.answer).length, flagged: Object.keys(r.flagged).length, incorrect: 0 };
  counts.incorrect = counts.all - counts.correct;

  // Re-take only the questions you got wrong or skipped. Uses the questions already on this device, so it works offline and costs nothing.
  async function retryMistakes() {
    if (!r) return;
    const wrong = r.questions.filter((q) => r.answers[q.id] !== q.answer);
    if (!wrong.length) return;
    const subjects = [...new Set(wrong.map((q) => q.subject))];
    const questions = subjects.flatMap((sub) => wrong.filter((q) => q.subject === sub));
    const dur = questions.length * 60;
    const session: Session = { id: newId(), mode: "topic", examType: r.examType, subjects, questions, answers: {}, flagged: {}, current: 0, startedAt: Date.now(), endsAt: Date.now() + dur * 1000, remaining: dur, durationSec: dur, source: "aloc" };
    await set("session", session);
    window.location.href = "/exam"; // full load: also works offline through the service worker
  }

  async function explain(qid: string) {
    if (ex[qid] && typeof ex[qid] === "object") { setOpen((o) => ({ ...o, [qid]: !o[qid] })); return; }
    if (ex[qid] === "loading") return;
    setOpen((o) => ({ ...o, [qid]: true }));
    setEx((p) => ({ ...p, [qid]: "loading" }));
    const cached = await get<Explanation>("explain:" + qid); // repeat clicks cost 0 credits (cached explanations stay available offline)
    if (cached) { setEx((p) => ({ ...p, [qid]: cached })); return; }
    if (!navigator.onLine) { setEx((p) => ({ ...p, [qid]: "offline" })); return; }
    try {
      const res = await fetch(`/api/questions/${encodeURIComponent(qid)}/explain`);
      if (res.status === 402) { setEx((p) => ({ ...p, [qid]: "pro" })); return; }
      if (!res.ok) throw new Error();
      const d = (await res.json()) as Explanation;
      await set("explain:" + qid, d);
      setEx((p) => ({ ...p, [qid]: d }));
    } catch { setEx((p) => ({ ...p, [qid]: "error" })); }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pb-20 pt-6 sm:px-6">
      <header className="flex items-center justify-between">
        <Link href="/" className="btn btn-ghost"><ArrowLeft size={16} /> Dashboard</Link>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">{r.synced ? <><Cloud size={16} /> Synced</> : <><CloudOff size={16} /> Saved on device, will sync when online</>}</span>
          <ThemeToggle />
        </div>
      </header>

      <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="glass mt-6 flex flex-col items-center gap-8 p-8 sm:flex-row">
        <ScoreRing value={r.percent} size={190} stroke={16} color={accent}>
          <div>
            <p className="font-display text-5xl font-extrabold leading-none">{r.total}</p>
            <p className="mt-1 text-sm font-semibold text-slate-500">{jamb ? `out of ${r.max}` : "percent"}</p>
          </div>
        </ScoreRing>
        <div className="text-center sm:text-left">
          <p className="font-display text-3xl font-extrabold">
            {r.percent >= 70 ? "Excellent work." : r.percent >= 50 ? "Solid effort. Keep going." : "Good start. Review and retry."}
          </p>
          <p className="mt-2 text-slate-600 dark:text-slate-300">
            {counts.correct} of {counts.all} correct in {formatTime(r.durationUsed)}.
            {!jamb && r.examType === "waec" && <> Estimated WAEC grade: <b>{waecGrade(r.percent)}</b>.</>}
          </p>
          {counts.incorrect > 0 && (
            <button onClick={retryMistakes} className="btn mt-4 text-white" style={{ background: accent }}><RotateCcw size={16} /> Retry my {counts.incorrect} mistake{counts.incorrect === 1 ? "" : "s"}</button>
          )}
          {jamb && (
            <div className="mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">
              {r.subjects.map((s) => (
                <span key={s.subject} className="rounded-full px-3 py-1 text-sm font-semibold" style={{ background: accent + "1A", color: accent }}>{subjectLabel(s.subject)} {Math.round(s.score)}</span>
              ))}
            </div>
          )}
        </div>
      </motion.section>

      <section className="glass mt-6 p-6" aria-label="Topic accuracy">
        <h2 className="font-display text-xl font-bold">Accuracy by topic</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">Weakest topics first. Drill these next.</p>
        <ul className="mt-4 space-y-3">
          {topics.map((t) => (
            <li key={t.subject + t.topic}>
              <div className="flex justify-between text-sm"><span className="font-medium">{t.topic} <span className="text-slate-500">({t.subject})</span></span><span className="tabular-nums">{t.correct}/{t.total}</span></div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <motion.div className="h-full rounded-full" style={{ background: t.pct >= 60 ? "#059669" : t.pct >= 40 ? "#F59E0B" : "#DC2626" }} initial={{ width: 0 }} animate={{ width: `${t.pct}%` }} transition={{ duration: 0.8 }} />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8" aria-label="Question review">
        <h2 className="font-display text-2xl font-bold">Review your answers</h2>
        <div className="mt-3 flex flex-wrap gap-2" role="tablist">
          {(["all", "correct", "incorrect", "flagged"] as Filter[]).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
              className={`rounded-full border px-4 py-1.5 text-sm font-semibold capitalize ${filter === f ? "border-transparent text-white" : "border-slate-200 bg-white/70 dark:border-slate-700 dark:bg-slate-800/60"}`}
              style={filter === f ? { background: accent } : undefined}>{f} ({counts[f]})</button>
          ))}
        </div>

        <div className="mt-5 space-y-4">
          {list.length === 0 && <p className="glass p-6 text-center text-slate-600 dark:text-slate-300">Nothing here. Try another filter.</p>}
          {list.map(({ q, i }) => {
            const mine = r.answers[q.id], ok = mine === q.answer, st = ex[q.id];
            return (
              <article key={q.id} className="glass p-5 sm:p-6">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <span className="rounded-full bg-slate-200 px-2.5 py-1 dark:bg-slate-700">Q{i + 1}</span>
                  <span className="rounded-full px-2.5 py-1 text-white" style={{ background: ok ? "#059669" : "#DC2626" }}>{ok ? "Correct" : mine ? "Incorrect" : "Not answered"}</span>
                  {r.flagged[q.id] && <span className="flex items-center gap-1 rounded-full bg-amber-300 px-2.5 py-1 text-slate-900"><Flag size={12} /> Flagged</span>}
                  <span className="text-slate-500">{subjectLabel(q.subject)}</span>
                  {q.topic && <span className="rounded-full border border-slate-300 px-2.5 py-1 dark:border-slate-600">{q.topic}</span>}
                </div>
                <p className="mt-3 font-display text-lg font-semibold leading-relaxed"><RichText text={q.question} /></p>
                <ul className="mt-4 grid gap-2">
                  {LETTERS.map((l) => {
                    const isAns = l === q.answer, isMine = l === mine;
                    const cls = isAns ? "border-emerald-500 bg-emerald-500/10" : isMine ? "border-red-500 bg-red-500/10" : "border-slate-200 dark:border-slate-700";
                    return (
                      <li key={l} className={`flex items-center gap-3 rounded-xl border-2 p-3 text-sm ${cls}`}>
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-200 text-xs font-bold dark:bg-slate-700">{l}</span>
                        <span className="flex-1"><RichText text={q.options[l]} /></span>
                        {isAns && <span className="flex items-center gap-1 text-xs font-bold text-emerald-600"><Check size={14} /> Correct answer</span>}
                        {isMine && !isAns && <span className="flex items-center gap-1 text-xs font-bold text-red-600"><X size={14} /> Your answer</span>}
                      </li>
                    );
                  })}
                </ul>
                <button onClick={() => explain(q.id)} className="btn btn-ghost mt-4" aria-expanded={!!open[q.id]}>
                  {st === "loading" ? <Loader2 size={16} className="animate-spin" /> : <Lightbulb size={16} />}
                  {open[q.id] && typeof st === "object" ? "Hide explanation" : "Explain answer"}
                </button>
                <AnimatePresence initial={false}>
                  {open[q.id] && st && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                      <div className="mt-4 space-y-3 text-sm">
                        {st === "loading" && <p className="text-slate-500">Loading explanation…</p>}
                        {st === "offline" && <p className="rounded-xl bg-amber-100 p-3 text-amber-900">You&apos;re offline. Reconnect and tap again to load this explanation.</p>}
                        {st === "pro" && (
                          <div className="flex items-start gap-3 rounded-xl border border-amber-400 bg-amber-50 p-4 text-amber-950 dark:bg-amber-400/10 dark:text-amber-100">
                            <Lock size={18} className="mt-0.5 shrink-0" />
                            <div><p className="font-bold">Explanations are a Pro feature</p><p>Pro (₦4,500/month) explains every answer and shows the common mistake. <Link href="/billing" className="font-bold underline">See Pro</Link></p></div>
                          </div>
                        )}
                        {st === "error" && <p className="rounded-xl bg-red-100 p-3 text-red-800">Couldn&apos;t load the explanation. Tap Explain answer to retry.</p>}
                        {typeof st === "object" && (
                          <>
                            <div className="rounded-xl p-4" style={{ background: accent + "14" }}><RichText text={st.explanation} className="leading-relaxed" /></div>
                            {st.commonMistake && (
                              <div className="flex gap-3 rounded-xl border border-amber-400 bg-amber-50 p-4 text-amber-950 dark:bg-amber-400/10 dark:text-amber-100">
                                <TriangleAlert size={18} className="mt-0.5 shrink-0" />
                                <div><p className="font-bold">Common mistake to avoid</p><p>{st.commonMistake}</p></div>
                              </div>
                            )}
                            {st.relatedTopics.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">Related topics:</span>
                                {st.relatedTopics.map((t) => <span key={t} className="rounded-full border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-600">{t}</span>)}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}
