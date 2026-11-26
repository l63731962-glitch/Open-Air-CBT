"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Calculator as CalcIcon, ChevronLeft, ChevronRight, Flag, Send, WifiOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import Calculator from "./Calculator";
import ConfirmModal from "./ConfirmModal";
import ResultsView from "./ResultsView";
import RichText from "./RichText";
import ThemeToggle from "./ThemeToggle";
import { useOnline } from "./useOnline";
import { del, get, set } from "@/lib/db";
import { LETTERS, formatTime, gradeSession, subjectLabel } from "@/lib/exam";
import { syncPending } from "@/lib/sync";
import type { ExamResult, Letter, Session } from "@/lib/types";

export default function ExamRunner() {
  const router = useRouter();
  const online = useOnline();
  const [s, setS] = useState<Session | null>(null);
  const [left, setLeft] = useState(0);
  const [calc, setCalc] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [finishedId, setFinishedId] = useState<string | null>(null);
  const sRef = useRef<Session | null>(null);
  const leftRef = useRef(0);
  const done = useRef(false);

  // Restore the saved session (works offline: it lives in IndexedDB).
  useEffect(() => {
    get<Session>("session").then((x) => {
      if (!x) { router.replace("/"); return; }
      const l = Math.max(0, Math.ceil((x.endsAt - Date.now()) / 1000));
      leftRef.current = l; setLeft(l); setS(x);
    });
  }, [router]);

  useEffect(() => {
    sRef.current = s;
    if (s && !done.current) set("session", { ...s, remaining: leftRef.current });
  }, [s]);

  const submit = useCallback(async () => {
    const cur = sRef.current;
    if (!cur || done.current) return;
    done.current = true;
    const res: ExamResult = gradeSession({ ...cur, remaining: leftRef.current }); // graded on-device
    const all = (await get<ExamResult[]>("results")) ?? [];
    await set("results", [res, ...all].slice(0, 30));
    await del("session");
    // Show results in place: a router.push would need the network, and the student may be offline.
    window.history.replaceState(null, "", `/results?id=${res.id}`);
    setFinishedId(res.id);
    syncPending();
  }, []);

  const ready = s !== null;
  useEffect(() => {
    if (!ready) return;
    let n = 0;
    const tick = () => {
      const cur = sRef.current;
      if (!cur || done.current) return; // finished: never re-save the session
      const l = Math.max(0, Math.ceil((cur.endsAt - Date.now()) / 1000));
      leftRef.current = l; setLeft(l);
      if (++n % 5 === 0) set("session", { ...cur, remaining: l });
      if (l <= 0) submit();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [ready, submit]);

  const go = useCallback((i: number) => setS((p) => p && { ...p, current: Math.min(Math.max(i, 0), p.questions.length - 1) }), []);
  const select = useCallback((l: Letter) => setS((p) => p && { ...p, answers: { ...p.answers, [p.questions[p.current].id]: l } }), []);
  const flag = useCallback(() => setS((p) => {
    if (!p) return p;
    const id = p.questions[p.current].id, f = { ...p.flagged };
    if (f[id]) delete f[id]; else f[id] = true;
    return { ...p, flagged: f };
  }), []);

  // JAMB-style keyboard navigation
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (done.current || confirm || e.ctrlKey || e.metaKey || e.altKey || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      const k = e.key.toLowerCase();
      if ("abcd".includes(k) && k.length === 1) select(k.toUpperCase() as Letter);
      else if (k === "n" || k === "arrowright") go((sRef.current?.current ?? 0) + 1);
      else if (k === "p" || k === "arrowleft") go((sRef.current?.current ?? 0) - 1);
      else if (k === "f") flag();
      else if (k === "s") setConfirm(true);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [confirm, select, go, flag]);

  if (finishedId) return <ResultsView id={finishedId} />;
  if (!s) return <div className="grid min-h-screen place-items-center text-slate-500">Loading your exam…</div>;

  const accent = s.examType === "utme" ? "#059669" : "#2563EB";
  const q = s.questions[s.current];
  const subjectIdx = s.questions.map((x, i) => (x.subject === q.subject ? i : -1)).filter((i) => i >= 0);
  const answered = Object.keys(s.answers).length;
  const flaggedN = Object.keys(s.flagged).length;
  const timerCls = left <= 120 ? "bg-red-600 text-white animate-pulse" : left <= 600 ? "bg-amber-400 text-slate-900" : "bg-slate-900 text-white dark:bg-white dark:text-slate-900";

  const statusStyle = (i: number): React.CSSProperties & { className: string } => {
    const x = s.questions[i];
    const cur = i === s.current, ans = !!s.answers[x.id], fl = !!s.flagged[x.id];
    if (fl) return { className: "text-slate-900", background: "#FBBF24", boxShadow: cur ? `0 0 0 3px ${accent}` : undefined };
    if (ans) return { className: "text-white", background: accent, boxShadow: cur ? `0 0 0 3px ${accent}55` : undefined };
    return { className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200", boxShadow: cur ? `0 0 0 3px ${accent}` : undefined };
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="glass sticky top-0 z-30 !rounded-none border-x-0 border-t-0 px-4 py-3">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3">
          <span className="rounded-xl px-3 py-1.5 font-display text-sm font-extrabold text-white" style={{ background: accent }}>{s.examType === "utme" ? "JAMB UTME" : "WAEC"}</span>
          <nav className="flex min-w-0 max-w-full flex-1 gap-1 overflow-x-auto" aria-label="Subjects">
            {s.subjects.length > 1 && s.subjects.map((sub) => {
              const on = sub === q.subject;
              return (
                <button key={sub} onClick={() => go(s.questions.findIndex((x) => x.subject === sub))}
                  className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-semibold transition ${on ? "text-white" : "hover:bg-slate-200/70 dark:hover:bg-slate-800"}`}
                  style={on ? { background: accent } : undefined}>{subjectLabel(sub)}</button>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {!online && <span className="hidden items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-800 sm:flex"><WifiOff size={14} /> Offline: progress saved on this device</span>}
            <div role="timer" aria-label="Time left" className={`rounded-xl px-3.5 py-1.5 font-mono text-lg font-bold tabular-nums transition-colors ${timerCls}`}>{formatTime(left)}</div>
            <button onClick={() => setCalc((c) => !c)} className="btn btn-ghost !px-3" aria-label="Calculator" aria-pressed={calc}><CalcIcon size={18} /></button>
            <ThemeToggle />
            <button onClick={() => setConfirm(true)} className="btn text-white" style={{ background: accent }}><Send size={16} /> Submit</button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-4 py-6 lg:grid-cols-[1fr_300px]">
        <section aria-live="polite">
          <AnimatePresence mode="wait">
            <motion.div key={q.id} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.18 }} className="glass p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                  Question {subjectIdx.indexOf(s.current) + 1} of {subjectIdx.length}
                  <span className="mx-2 text-slate-400">|</span>{subjectLabel(q.subject)}{q.year ? `, ${q.year}` : ""}
                </p>
                <button onClick={flag} aria-pressed={!!s.flagged[q.id]} className={`btn !py-1.5 ${s.flagged[q.id] ? "bg-amber-400 text-slate-900" : "btn-ghost"}`}>
                  <Flag size={15} /> {s.flagged[q.id] ? "Flagged" : "Flag for review"}
                </button>
              </div>
              <h1 className="mt-5 font-display text-xl font-semibold leading-relaxed sm:text-2xl"><RichText text={q.question} /></h1>
              {q.image && /* eslint-disable-next-line @next/next/no-img-element */ <img src={q.image} alt="Diagram for this question" className="mt-4 max-h-72 rounded-2xl bg-white object-contain p-2" />}
              <div className="mt-6 grid gap-3" role="radiogroup" aria-label="Answer options">
                {LETTERS.map((l) => {
                  const on = s.answers[q.id] === l;
                  return (
                    <motion.button key={l} role="radio" aria-checked={on} onClick={() => select(l)} whileTap={{ scale: 0.985 }}
                      animate={{ scale: on ? 1.01 : 1 }} transition={{ type: "spring", stiffness: 400, damping: 22 }}
                      className="flex items-center gap-4 rounded-2xl border-2 p-4 text-left text-base transition-colors"
                      style={on ? { borderColor: accent, background: accent + "1A" } : { borderColor: "rgba(148,163,184,.35)" }}>
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl font-display font-bold transition-colors"
                        style={on ? { background: accent, color: "#fff" } : { background: "rgba(148,163,184,.2)" }}>{l}</span>
                      <RichText text={q.options[l]} />
                    </motion.button>
                  );
                })}
              </div>
              <div className="mt-8 flex justify-between">
                <button className="btn btn-ghost" disabled={s.current === 0} onClick={() => go(s.current - 1)}><ChevronLeft size={18} /> Previous</button>
                <button className="btn text-white" disabled={s.current === s.questions.length - 1} onClick={() => go(s.current + 1)} style={{ background: accent }}>Next <ChevronRight size={18} /></button>
              </div>
            </motion.div>
          </AnimatePresence>
        </section>

        <aside className="glass h-fit p-5 lg:sticky lg:top-24" aria-label="Question navigator">
          <p className="font-display font-bold">{subjectLabel(q.subject)}</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">{answered} of {s.questions.length} answered{flaggedN ? `, ${flaggedN} flagged` : ""}</p>
          <div className="mt-4 grid grid-cols-5 gap-2">
            {subjectIdx.map((i, n) => {
              const { className, ...style } = statusStyle(i);
              return (
                <button key={i} onClick={() => go(i)} aria-label={`Question ${n + 1}${s.answers[s.questions[i].id] ? ", answered" : ""}${s.flagged[s.questions[i].id] ? ", flagged" : ""}`}
                  aria-current={i === s.current} className={`h-10 rounded-xl text-sm font-bold transition hover:scale-105 ${className}`} style={style}>{n + 1}</button>
              );
            })}
          </div>
          <ul className="mt-5 grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
            <li className="flex items-center gap-2"><i className="h-3 w-3 rounded" style={{ background: accent }} /> Answered</li>
            <li className="flex items-center gap-2"><i className="h-3 w-3 rounded bg-slate-300 dark:bg-slate-600" /> Unanswered</li>
            <li className="flex items-center gap-2"><i className="h-3 w-3 rounded bg-amber-400" /> Flagged</li>
            <li className="flex items-center gap-2"><i className="h-3 w-3 rounded ring-2" style={{ ["--tw-ring-color" as string]: accent }} /> Current</li>
          </ul>
          <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Keys: A B C D answer, N or → next, P or ← previous, F flag, S submit.</p>
        </aside>
      </main>

      {calc && <Calculator accent={accent} onClose={() => setCalc(false)} />}

      <ConfirmModal open={confirm} title="Submit your exam?" confirmLabel="Submit now" accent={accent} onConfirm={submit} onCancel={() => setConfirm(false)}>
        <p>You answered <b>{answered}</b> of <b>{s.questions.length}</b> questions.</p>
        {s.questions.length - answered > 0 && <p className="mt-1 text-red-600 dark:text-red-400">{s.questions.length - answered} unanswered will be marked wrong.</p>}
        {flaggedN > 0 && <p className="mt-1">{flaggedN} flagged for review.</p>}
        <p className="mt-1">{formatTime(left)} left. You can&apos;t change answers after submitting.</p>
      </ConfirmModal>
    </div>
  );
}
