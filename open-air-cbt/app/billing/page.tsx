import { ArrowLeft, Check, Crown } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import PayButton from "@/components/PayButton";
import ThemeToggle from "@/components/ThemeToggle";
import { getAuth } from "@/lib/server/auth";
import { demoMode } from "@/lib/server/config";
import { sbAdmin } from "@/lib/server/supabase";
import { FREE_MAX_QUESTIONS, FREE_TESTS_PER_DAY, PRICE_NGN, PRO_DAYS } from "@/lib/plan";

export const dynamic = "force-dynamic";
const date = (d: string | Date) => new Date(d).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });

export default async function Billing() {
  const a = await getAuth();
  if (!a) redirect("/login?next=/billing");
  const paid = !!a.expiresAt && new Date(a.expiresAt).getTime() > Date.now();
  const daysLeft = paid ? Math.ceil((new Date(a.expiresAt!).getTime() - Date.now()) / 864e5) : 0;
  const payments: { reference: string; amount_kobo: number; paid_at: string }[] = demoMode() ? [] :
    ((await sbAdmin().from("payments").select("reference,amount_kobo,paid_at").eq("user_id", a.id).order("paid_at", { ascending: false }).limit(12)).data ?? []);

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6">
      <header className="flex items-center justify-between">
        <Link href="/" className="btn btn-ghost"><ArrowLeft size={16} /> Dashboard</Link>
        <ThemeToggle />
      </header>
      <h1 className="mt-8 font-display text-4xl font-extrabold tracking-tight">OPEN AIR CBT Pro</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-300">One simple plan. Pay monthly by card, bank transfer or USSD through Paystack.</p>

      <section className="glass mt-6 flex items-center gap-4 p-5">
        <div className="grid h-12 w-12 place-items-center rounded-2xl text-white" style={{ background: paid ? "#059669" : "#64748b" }}><Crown size={24} /></div>
        <div>
          <p className="font-display text-lg font-bold">{a.isAdmin ? "Owner account: Pro is always on" : paid ? `Pro is active until ${date(a.expiresAt!)}` : "You're on the Free plan"}</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">{paid && !a.isAdmin ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left. Renewing adds ${PRO_DAYS} days on top of what you have.` : `${FREE_TESTS_PER_DAY} short tests a day (up to ${FREE_MAX_QUESTIONS} questions each).`}</p>
        </div>
      </section>

      <section className="glass mt-6 p-6">
        <p className="font-display text-5xl font-extrabold">₦{PRICE_NGN.toLocaleString("en-NG")}<span className="text-lg font-semibold text-slate-500"> / month</span></p>
        <ul className="mt-5 space-y-2.5">
          {["Full 4-subject JAMB mock: 180 questions in 2 hours, scored out of 400", "Unlimited WAEC practice and topic drills with up to 60 questions", "Explain Answer with common-mistake tips on every question", "Smart drill on your weakest topics and retry-your-mistakes", "Your history is saved to your account across devices"].map((f) => (
            <li key={f} className="flex gap-3 text-sm"><span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-white"><Check size={13} /></span>{f}</li>
          ))}
        </ul>
        <div className="mt-6"><PayButton label={paid ? `Renew for ₦${PRICE_NGN.toLocaleString("en-NG")}` : `Pay ₦${PRICE_NGN.toLocaleString("en-NG")} with Paystack`} /></div>
        <p className="mt-3 text-center text-xs text-slate-500">Each payment gives {PRO_DAYS} days of Pro, and we email a reminder before it ends.</p>
      </section>

      {payments.length > 0 && (
        <section className="glass mt-6 p-6">
          <h2 className="font-display text-xl font-bold">Payment history</h2>
          <ul className="mt-3 divide-y divide-slate-200 text-sm dark:divide-slate-700">
            {payments.map((p) => (
              <li key={p.reference} className="flex items-center justify-between py-2.5"><span>{date(p.paid_at)} <span className="ml-2 font-mono text-xs text-slate-500">{p.reference}</span></span><b>₦{(p.amount_kobo / 100).toLocaleString("en-NG")}</b></li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
