"use client";
import { motion } from "framer-motion";
import { Check, Loader2, Mail } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import ThemeToggle from "@/components/ThemeToggle";

function Form() {
  const next = useSearchParams().get("next") ?? "/";
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (cooldown <= 0) return; const t = setTimeout(() => setCooldown((c) => c - 1), 1000); return () => clearTimeout(t); }, [cooldown]);
  useEffect(() => { if (step === "code") codeRef.current?.focus(); }, [step]);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/auth/send-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Something went wrong.");
      setStep("code"); setCooldown(30);
    } catch (err) { setError(err instanceof Error ? err.message : "Network problem. Try again."); }
    setBusy(false);
  }
  async function verify(value: string) {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/auth/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, code: value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Could not sign in.");
      window.location.href = next.startsWith("/") && !next.startsWith("//") ? next : "/"; // full load so the new session cookie is used everywhere
    } catch (err) { setError(err instanceof Error ? err.message : "Network problem. Try again."); setCode(""); setBusy(false); }
  }

  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="glass w-full max-w-md !bg-white/80 p-8 dark:!bg-slate-900/70">
      <div className="flex items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-2xl font-display text-xl font-extrabold text-white" style={{ background: "linear-gradient(135deg,#059669,#2563EB)" }}>O</div>
        <span className="font-display text-xl font-extrabold tracking-tight">OPEN AIR CBT</span>
      </div>
      <h1 className="mt-6 font-display text-3xl font-extrabold leading-tight">{step === "email" ? "Sign in to practise" : "Check your email"}</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        {step === "email" ? "No password. We email you a 6-digit code." : <>We sent a 6-digit code to <b>{email}</b>. It can take a minute to arrive; check spam too.</>}
      </p>

      {step === "email" ? (
        <form onSubmit={send} className="mt-6 space-y-4">
          <label className="block text-sm font-semibold">Email address
            <div className="relative mt-2"><Mail size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="email" required autoFocus autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@gmail.com"
                className="w-full rounded-2xl border border-slate-200 bg-white/80 py-3 pl-10 pr-3 font-normal outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800/70" /></div>
          </label>
          <button disabled={busy || !email} className="btn w-full py-3.5 text-base text-white disabled:opacity-50" style={{ background: "#059669" }}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : null} Send my code
          </button>
        </form>
      ) : (
        <div className="mt-6 space-y-4">
          <input ref={codeRef} value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label="6-digit code" placeholder="••••••"
            onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setCode(v); if (v.length === 6) verify(v); }}
            className="w-full rounded-2xl border border-slate-200 bg-white/80 py-4 text-center font-mono text-3xl tracking-[0.5em] outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800/70" />
          <button disabled={busy || code.length !== 6} onClick={() => verify(code)} className="btn w-full py-3.5 text-base text-white disabled:opacity-50" style={{ background: "#059669" }}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Sign in
          </button>
          <div className="flex justify-between text-sm">
            <button onClick={() => { setStep("email"); setCode(""); setError(""); }} className="text-slate-600 underline dark:text-slate-300">Use a different email</button>
            <button disabled={cooldown > 0 || busy} onClick={() => send()} className="font-semibold text-emerald-700 disabled:text-slate-400 dark:text-emerald-400">{cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-100 p-3 text-sm text-red-800">{error}</p>}
      <ul className="mt-8 space-y-1.5 border-t border-slate-200 pt-5 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
        <li>Free: 3 short practice tests a day</li>
        <li>Pro, ₦4,500 a month: full JAMB mock, unlimited practice, answer explanations</li>
      </ul>
    </motion.div>
  );
}

export default function LoginPage() {
  return (
    <main className="relative grid min-h-screen place-items-center px-4 py-10">
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      <Suspense fallback={null}><Form /></Suspense>
    </main>
  );
}
