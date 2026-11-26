import { Resend } from "resend";
import { track } from "./usage";
import { appUrl } from "./config";
import { PRICE_NGN } from "../plan";

const FROM = () => process.env.RESEND_FROM ?? "OPEN AIR CBT <onboarding@resend.dev>";
let client: Resend | null = null;

export async function sendEmail(p: { to: string; subject: string; html: string }): Promise<{ ok: boolean }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === "production") { console.error("[email] RESEND_API_KEY is not set"); return { ok: false }; }
    console.log(`[email:dev] to=${p.to} | ${p.subject}\n${p.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 300)}`);
    return { ok: true };
  }
  try {
    const { error } = await (client ??= new Resend(key)).emails.send({ from: FROM(), to: p.to, subject: p.subject, html: p.html });
    if (error) { console.error("[email] Resend error:", error); return { ok: false }; }
    track("emails_sent");
    return { ok: true };
  } catch (e) { console.error("[email] failed:", e); return { ok: false }; }
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const shell = (title: string, body: string) => `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:480px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
<div style="background:linear-gradient(135deg,#059669,#2563EB);padding:18px 24px;color:#fff;font-weight:800;font-size:18px;letter-spacing:.3px">OPEN AIR CBT</div>
<div style="padding:24px"><h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>${body}</div></div>
<p style="font-size:12px;color:#64748b;text-align:center;margin-top:16px">JAMB and WAEC practice that keeps working when the network drops.</p></div></body></html>`;
const p = (t: string) => `<p style="font-size:15px;line-height:1.6;margin:0 0 12px">${t}</p>`;
const btn = (href: string, label: string) => `<p style="margin:20px 0"><a href="${esc(href)}" style="background:#059669;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:700;display:inline-block">${esc(label)}</a></p>`;

export const loginCodeEmail = (code: string) => ({
  subject: `${code} is your OPEN AIR CBT sign-in code`,
  html: shell("Your sign-in code", p("Enter this code in the app to sign in:") +
    `<p style="font-size:34px;letter-spacing:8px;font-weight:800;margin:8px 0 16px;color:#059669">${esc(code)}</p>` +
    p("It expires in 1 hour. If you didn't ask for it, you can ignore this email.")),
});
export const welcomeEmail = () => ({
  subject: "Welcome to OPEN AIR CBT",
  html: shell("Welcome aboard", p("You can start practising right away: timed JAMB UTME and WAEC questions, with an on-device calculator and keyboard shortcuts.") +
    p(`Free students get ${3} short tests a day. <b>Pro (₦${PRICE_NGN.toLocaleString("en-NG")}/month)</b> unlocks the full 4-subject JAMB mock, unlimited practice and answer explanations.`) + btn(appUrl(), "Open the app")),
});
export const receiptEmail = (amountNgn: number, ref: string, until: Date) => ({
  subject: "Payment received: OPEN AIR CBT Pro is active",
  html: shell("Thank you, Pro is active", p(`We received your payment of <b>₦${amountNgn.toLocaleString("en-NG")}</b>.`) +
    p(`Your Pro access runs until <b>${until.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}</b>.`) +
    p(`Reference: <code>${esc(ref)}</code>`) + btn(appUrl(), "Start practising")),
});
export const reminderEmail = (until: Date) => ({
  subject: "Your OPEN AIR CBT Pro ends soon",
  html: shell("Pro ends in a few days", p(`Your Pro access ends on <b>${until.toLocaleDateString("en-NG", { day: "numeric", month: "long" })}</b>. Renew now and the extra days are added on top, nothing is lost.`) + btn(`${appUrl()}/billing`, `Renew for ₦${PRICE_NGN.toLocaleString("en-NG")}`)),
});
export const adminAlertEmail = (lines: { level: string; title: string; text: string }[], summary: string) => ({
  subject: `OPEN AIR CBT: ${lines.length} usage warning${lines.length > 1 ? "s" : ""}`,
  html: shell("Usage warnings", p(esc(summary)) + lines.map((l) => `<div style="border-left:4px solid ${l.level === "upgrade" ? "#DC2626" : l.level === "watch" ? "#F59E0B" : "#64748b"};padding:8px 12px;margin:10px 0;background:#f8fafc"><b>${esc(l.title)}</b><br><span style="font-size:14px">${esc(l.text)}</span></div>`).join("") + btn(`${appUrl()}/admin`, "Open the cost meter")),
});
