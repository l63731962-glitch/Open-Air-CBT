"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

// Tells the server "this student is here" every 45 s while the tab is visible. That is what the owner's live counter reads.
export default function Heartbeat() {
  const path = usePathname();
  useEffect(() => {
    if (path.startsWith("/login")) return;
    const state = path.startsWith("/admin") ? "admin" : path.startsWith("/exam") ? "exam" : "browsing";
    let stopped = false;
    const beat = async (start = false) => {
      if (stopped || document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const r = await fetch("/api/presence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ state, start }) });
        if (r.status === 401) stopped = true;
      } catch { /* offline: try again next tick */ }
    };
    let first = false;
    try { first = !sessionStorage.getItem("oa_open"); sessionStorage.setItem("oa_open", "1"); } catch { /* private mode */ }
    beat(first);
    const id = setInterval(() => beat(), 45_000);
    const onVis = () => { if (document.visibilityState === "visible") beat(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { stopped = true; clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [path]);
  return null;
}
