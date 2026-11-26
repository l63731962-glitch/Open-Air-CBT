import { CheckCircle2, Clock, XCircle } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/server/auth";
import { activate, paystackConfigured, type ActivateResult } from "@/lib/server/paystack";

export const dynamic = "force-dynamic";

// Paystack sends the student back here after checkout. We verify the payment with Paystack (never trust the URL).
export default async function Callback({ searchParams }: { searchParams: Promise<{ reference?: string; trxref?: string }> }) {
  const sp = await searchParams;
  const ref = sp.reference ?? sp.trxref;
  const a = await getAuth();
  if (!a) redirect("/login");

  let r: ActivateResult;
  if (!ref || !paystackConfigured()) r = { ok: false, message: "No payment reference found." };
  else {
    try { r = await activate(ref); }
    catch (e) { console.error("[billing] verify failed:", e); r = { ok: false, pending: true, message: "We couldn't confirm the payment just yet." }; }
  }
  const tone = r.ok ? "ok" : r.pending ? "wait" : "fail";
  const Icon = tone === "ok" ? CheckCircle2 : tone === "wait" ? Clock : XCircle;

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="glass w-full max-w-md p-8 text-center">
        <Icon size={56} className={`mx-auto ${tone === "ok" ? "text-emerald-600" : tone === "wait" ? "text-amber-500" : "text-red-600"}`} />
        <h1 className="mt-4 font-display text-3xl font-extrabold">{tone === "ok" ? "Pro is active" : tone === "wait" ? "Payment pending" : "Payment not completed"}</h1>
        <p className="mt-3 text-slate-600 dark:text-slate-300">
          {tone === "ok" ? `Thank you! Your Pro access runs until ${r.expiresAt ? new Date(r.expiresAt).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" }) : "next month"}. A receipt is on its way to your email.`
            : tone === "wait" ? `${r.message ?? ""} If your bank has already debited you, Pro switches on automatically within a few minutes.` : r.message}
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <Link href="/" className="btn text-white" style={{ background: "#059669" }}>Back to practising</Link>
          {tone !== "ok" && <Link href="/billing" className="btn btn-ghost">Try again</Link>}
        </div>
        {ref && <p className="mt-5 font-mono text-xs text-slate-500">Reference: {ref}</p>}
      </div>
    </main>
  );
}
