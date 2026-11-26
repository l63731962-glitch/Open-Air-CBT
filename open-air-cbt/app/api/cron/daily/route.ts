import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_EMAIL, demoMode, serverConfig } from "@/lib/server/config";
import { adminAlertEmail, reminderEmail, sendEmail } from "@/lib/server/email";
import { sbAdmin } from "@/lib/server/supabase";
import { collect } from "@/lib/server/stats";
import { flush, track } from "@/lib/server/usage";
import { evaluate } from "@/lib/pricing";
import { nairaK } from "@/lib/format";

export const dynamic = "force-dynamic";

// Call once a day (cron-job.org, or Supabase pg_cron): GET/POST with  Authorization: Bearer <CRON_SECRET>
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!secret || got.length !== secret.length || !timingSafeEqual(Buffer.from(got), Buffer.from(secret))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (demoMode()) return NextResponse.json({ ok: true, demo: true });

  const db = sbAdmin(), out = { reminders: 0, warnings: 0, emailed: false };
  const now = Date.now();
  await flush();

  // 1. Pro ending within 3 days: one reminder per expiry date
  const { data: due } = await db.from("profiles").select("id,email,plan_expires_at,reminder_sent_for")
    .gt("plan_expires_at", new Date(now).toISOString()).lt("plan_expires_at", new Date(now + 3 * 864e5).toISOString());
  for (const p of (due ?? []) as any[]) {
    if (p.reminder_sent_for && new Date(p.reminder_sent_for).getTime() === new Date(p.plan_expires_at).getTime()) continue;
    const r = await sendEmail({ to: p.email, ...reminderEmail(new Date(p.plan_expires_at)) });
    if (r.ok) { await db.from("profiles").update({ reminder_sent_for: p.plan_expires_at }).eq("id", p.id); out.reminders++; }
  }
  // 2. housekeeping
  await db.from("presence").delete().lt("last_seen", new Date(now - 864e5).toISOString());
  await db.from("free_usage").delete().lt("day", new Date(now - 7 * 864e5).toISOString().slice(0, 10));

  // 3. cost warnings to the owner
  const { usage } = await collect();
  const ev = evaluate(usage, serverConfig());
  const warn = ev.alerts.filter((a) => a.level !== "info");
  out.warnings = warn.length;
  if (warn.length) {
    const summary = `Today: ${usage.liveNow} live now, peak ${usage.peakLive} this month, ${usage.subscribers} subscribers, revenue so far ${nairaK(usage.revenueKobo)}. Estimated running cost ₦${Math.round(ev.costNgn.current).toLocaleString("en-NG")}/month on the current plans.`;
    out.emailed = (await sendEmail({ to: ADMIN_EMAIL, ...adminAlertEmail(warn, summary) })).ok;
  }
  track("cron_runs");
  return NextResponse.json({ ok: true, ...out });
}
export const GET = run;
export const POST = run;
