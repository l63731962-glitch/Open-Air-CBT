"use client";
import { Loader2, ShieldCheck } from "lucide-react";
import { useState } from "react";

export default function PayButton({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function pay() {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/paystack/initialize", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.url) throw new Error(j.error ?? "Could not start the payment.");
      window.location.href = j.url; // Paystack's hosted checkout
    } catch (e) { setError(e instanceof Error ? e.message : "Network problem. Try again."); setBusy(false); }
  }
  return (
    <div>
      <button onClick={pay} disabled={busy} className="btn w-full py-3.5 text-base text-white disabled:opacity-60" style={{ background: "#059669" }}>
        {busy ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />} {label}
      </button>
      {error && <p role="alert" className="mt-3 rounded-xl bg-red-100 p-3 text-sm text-red-800">{error}</p>}
    </div>
  );
}
