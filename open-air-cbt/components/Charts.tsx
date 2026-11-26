"use client";
import { motion } from "framer-motion";

export function ScoreRing({ value, size = 120, stroke = 10, color = "#059669", children }: {
  value: number; size?: number; stroke?: number; color?: string; children?: React.ReactNode;
}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-slate-200 dark:stroke-slate-700" />
        <motion.circle
          cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} stroke={color} strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - v / 100) }}
          transition={{ duration: 1.1, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

export function Sparkline({ data, color = "#059669", w = 160, h = 48, max = 100, empty = "Take 2 tests to see a trend" }: { data: number[]; color?: string; w?: number; h?: number; max?: number; empty?: string }) {
  if (data.length < 2) return <div className="grid h-12 place-items-center text-xs text-slate-500">{empty}</div>;
  const pts = data.map((d, i) => [(i / (data.length - 1)) * (w - 8) + 4, h - 6 - (Math.max(0, Math.min(max, d)) / max) * (h - 12)]);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg width={w} height={h} role="img" aria-label="Recent test scores">
      <motion.path d={path} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9 }} />
      <circle cx={last[0]} cy={last[1]} r={4} fill={color} />
    </svg>
  );
}
