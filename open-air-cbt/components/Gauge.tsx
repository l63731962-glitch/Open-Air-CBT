"use client";
import { useEffect, useState } from "react";

const pt = (r: number, p: number): [number, number] => { const a = Math.PI * (1 + p / 100); return [100 + r * Math.cos(a), 100 + r * Math.sin(a)]; };
const arc = (r: number, from: number, to: number) => { const [x1, y1] = pt(r, from), [x2, y2] = pt(r, to); return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
export const COLOR = { ok: "#059669", watch: "#F59E0B", upgrade: "#DC2626" } as const;

// A real "meter": coloured arc (green, amber, red) with a needle that swings to the current reading.
export default function Gauge({ pct, status, title, value, sub }: { pct: number; status: keyof typeof COLOR; title: string; value: string; sub: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => { const t = setTimeout(() => setShown(Math.max(0, Math.min(100, pct))), 60); return () => clearTimeout(t); }, [pct]);
  return (
    <div className="glass p-4 text-center" role="img" aria-label={`${title}: ${value}, ${Math.round(pct)}% of limit, status ${status}`}>
      <p className="font-display text-sm font-bold">{title}</p>
      <svg viewBox="0 0 200 118" className="mx-auto mt-1 w-full max-w-[220px]">
        <path d={arc(80, 0, 100)} stroke="currentColor" className="text-slate-200 dark:text-slate-700" strokeWidth={16} fill="none" strokeLinecap="round" />
        <path d={arc(80, 0, 70)} stroke={COLOR.ok} strokeWidth={16} fill="none" strokeLinecap="round" opacity={0.9} />
        <path d={arc(80, 71, 90)} stroke={COLOR.watch} strokeWidth={16} fill="none" opacity={0.9} />
        <path d={arc(80, 91, 100)} stroke={COLOR.upgrade} strokeWidth={16} fill="none" strokeLinecap="round" opacity={0.9} />
        <g style={{ transform: `rotate(${-90 + shown * 1.8}deg)`, transformOrigin: "100px 100px", transition: "transform 900ms cubic-bezier(.2,.9,.25,1.15)" }}>
          <line x1="100" y1="100" x2="100" y2="34" stroke={COLOR[status]} strokeWidth={4} strokeLinecap="round" />
        </g>
        <circle cx="100" cy="100" r="8" fill={COLOR[status]} />
      </svg>
      <p className="-mt-1 font-display text-xl font-extrabold" style={{ color: COLOR[status] }}>{value}</p>
      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{sub}</p>
    </div>
  );
}
