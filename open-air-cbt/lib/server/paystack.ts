import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sbAdmin } from "./supabase";
import { appUrl } from "./config";
import { sendEmail, receiptEmail } from "./email";
import { track } from "./usage";
import { PRICE_KOBO, PRO_DAYS } from "../plan";

const API = "https://api.paystack.co";
const key = () => { const k = process.env.PAYSTACK_SECRET_KEY; if (!k) throw new Error("PAYSTACK_SECRET_KEY is not set"); return k; };
export const paystackConfigured = () => !!process.env.PAYSTACK_SECRET_KEY;

async function ps(path: string, init?: RequestInit) {
  const r = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.status) throw new Error(j.message ?? `Paystack ${r.status}`);
  return j.data;
}

export async function initialize(email: string, userId: string) {
  const reference = "oac_" + randomBytes(9).toString("hex");
  const body: Record<string, unknown> = {
    email, amount: PRICE_KOBO, currency: "NGN", reference,
    callback_url: `${appUrl()}/billing/callback`,
    metadata: { user_id: userId, product: "open-air-cbt-pro-30d" },
  };
  // Optional: set PAYSTACK_PLAN_CODE (a N4,500 monthly plan from your dashboard) so cards renew automatically.
  if (process.env.PAYSTACK_PLAN_CODE) body.plan = process.env.PAYSTACK_PLAN_CODE;
  const d = await ps("/transaction/initialize", { method: "POST", body: JSON.stringify(body) });
  return { url: d.authorization_url as string, reference };
}

export function validSignature(raw: string, sig: string | null) {
  if (!sig) return false;
  const expected = Buffer.from(createHmac("sha512", key()).update(raw).digest("hex"));
  const got = Buffer.from(sig);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

export interface ActivateResult { ok: boolean; pending?: boolean; already?: boolean; expiresAt?: string | null; message?: string }

// Safe to call many times for the same reference (callback page + webhook): it only extends Pro once.
export async function activate(reference: string): Promise<ActivateResult> {
  const d = await ps(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (d.status !== "success")
    return { ok: false, pending: ["pending", "ongoing", "processing", "queued"].includes(d.status), message: d.status === "abandoned" ? "The payment was not completed." : `Payment status: ${d.status}.` };
  if (d.currency !== "NGN" || Number(d.amount) < PRICE_KOBO) return { ok: false, message: "The amount paid does not match the Pro price." };

  const db = sbAdmin();
  let userId: string | undefined = d.metadata?.user_id;
  let email: string | undefined = d.customer?.email?.toLowerCase();
  if (!userId && email) userId = (await db.from("profiles").select("id").eq("email", email).maybeSingle()).data?.id;
  if (!userId) return { ok: false, message: `Could not match this payment to an account. Keep reference ${reference} and contact support.` };

  const { data: exp, error } = await db.rpc("apply_payment", {
    p_user: userId, p_ref: d.reference, p_amount: Number(d.amount), p_fees: d.fees != null ? Number(d.fees) : null,
    p_raw: { channel: d.channel, paid_at: d.paid_at, email }, p_days: PRO_DAYS,
  });
  if (error) throw error;
  if (exp) {
    track("payments_ok");
    if (!email) email = (await db.from("profiles").select("email").eq("id", userId).maybeSingle()).data?.email;
    if (email) { const t = receiptEmail(Number(d.amount) / 100, d.reference, new Date(exp)); void sendEmail({ to: email, ...t }); }
    return { ok: true, expiresAt: exp as string };
  }
  const { data: prof } = await db.from("profiles").select("plan_expires_at").eq("id", userId).maybeSingle();
  return { ok: true, already: true, expiresAt: prof?.plan_expires_at ?? null };
}
