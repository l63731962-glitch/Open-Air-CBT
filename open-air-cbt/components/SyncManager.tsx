"use client";
import { useEffect } from "react";
import { syncPending } from "@/lib/sync";

export default function SyncManager() {
  useEffect(() => {
    syncPending();
    window.addEventListener("online", syncPending);
    // The service worker keeps the app shell available when the network drops (reloads, "back to dashboard").
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => reg.active?.postMessage("precache")) // signed-in pages only get cached once we're signed in
        .catch(() => { /* unsupported or blocked: the app still works online */ });
    }
    return () => window.removeEventListener("online", syncPending);
  }, []);
  return null;
}
