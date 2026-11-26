"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect } from "react";

export default function ConfirmModal({ open, title, children, confirmLabel, cancelLabel = "Keep working", accent, onConfirm, onCancel }: {
  open: boolean; title: string; children: React.ReactNode; confirmLabel: string; cancelLabel?: string;
  accent: string; onConfirm: () => void; onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onCancel]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onCancel}>
          <motion.div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
            className="glass w-full max-w-md !bg-white p-6 dark:!bg-slate-900"
            initial={{ scale: 0.94, y: 12 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.96, opacity: 0 }}>
            <h2 className="font-display text-xl font-bold">{title}</h2>
            <div className="mt-3 text-sm text-slate-600 dark:text-slate-300">{children}</div>
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn btn-ghost" onClick={onCancel}>{cancelLabel}</button>
              <button autoFocus className="btn text-white" style={{ background: accent }} onClick={onConfirm}>{confirmLabel}</button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
