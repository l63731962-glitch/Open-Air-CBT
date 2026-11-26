"use client";
import { motion } from "framer-motion";
import { X } from "lucide-react";
import { useState } from "react";

const FNS = ["sin", "cos", "tan", "asin", "acos", "atan", "log", "ln", "sqrt", "exp", "abs", "pi", "e"];
type Key = [label: string, insert?: string];
const KEYS: Key[] = [
  ["sin", "sin("], ["cos", "cos("], ["tan", "tan("], ["(", "("], [")", ")"],
  ["log", "log("], ["ln", "ln("], ["√", "sqrt("], ["^", "^"], ["π", "pi"],
  ["7"], ["8"], ["9"], ["÷", "/"], ["C"],
  ["4"], ["5"], ["6"], ["×", "*"], ["⌫"],
  ["1"], ["2"], ["3"], ["−", "-"], ["eˣ", "exp("],
  ["0"], ["."], ["Ans"], ["+"], ["="],
];

export default function Calculator({ onClose, accent }: { onClose: () => void; accent: string }) {
  const [expr, setExpr] = useState("");
  const [res, setRes] = useState("");
  const [deg, setDeg] = useState(true);
  const [ans, setAns] = useState(0);

  const evaluate = () => {
    try {
      const src = expr.replace(/\^/g, "**");
      const ids = src.match(/[a-z]+/g) ?? [];
      if (!src.trim() || ids.some((i) => !FNS.includes(i)) || /[^0-9a-z+\-*/().,\s]/.test(src)) throw new Error("bad");
      const k = deg ? Math.PI / 180 : 1;
      const f = new Function(...FNS, `"use strict"; return (${src});`);
      const v = f(
        (x: number) => Math.sin(x * k), (x: number) => Math.cos(x * k), (x: number) => Math.tan(x * k),
        (x: number) => Math.asin(x) / k, (x: number) => Math.acos(x) / k, (x: number) => Math.atan(x) / k,
        Math.log10, Math.log, Math.sqrt, Math.exp, Math.abs, Math.PI, Math.E,
      ) as number;
      if (typeof v !== "number" || !isFinite(v)) throw new Error("bad");
      const out = Number(v.toPrecision(12));
      setRes(String(out)); setAns(out);
    } catch { setRes("Error"); }
  };

  const press = ([label, ins]: Key) => {
    if (label === "C") { setExpr(""); setRes(""); }
    else if (label === "⌫") setExpr((e) => e.slice(0, -1));
    else if (label === "=") evaluate();
    else if (label === "Ans") setExpr((e) => e + String(ans));
    else setExpr((e) => e + (ins ?? label));
  };

  return (
    <motion.div drag dragMomentum={false} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
      className="glass fixed bottom-6 right-6 z-40 w-72 cursor-grab !bg-white p-3 active:cursor-grabbing dark:!bg-slate-900"
      role="dialog" aria-label="Scientific calculator">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-semibold">Calculator <span className="font-normal text-slate-500">(drag to move)</span></span>
        <div className="flex items-center gap-1">
          <button onClick={() => setDeg((d) => !d)} className="rounded-lg px-2 py-1 text-xs font-bold" style={{ background: accent + "22", color: accent }}>{deg ? "DEG" : "RAD"}</button>
          <button onClick={onClose} aria-label="Close calculator" className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={16} /></button>
        </div>
      </div>
      <input value={expr} onChange={(e) => setExpr(e.target.value)} onKeyDown={(e) => e.key === "Enter" && evaluate()}
        onPointerDownCapture={(e) => e.stopPropagation()} inputMode="decimal" aria-label="Expression" placeholder="0"
        className="w-full rounded-xl bg-slate-100 px-3 py-2 text-right font-mono text-sm outline-none dark:bg-slate-800" />
      <div className="mb-2 h-7 px-1 text-right font-mono text-xl font-bold">{res}</div>
      <div className="grid grid-cols-5 gap-1.5">
        {KEYS.map((k) => (
          <button key={k[0]} onClick={() => press(k)}
            className={`rounded-xl py-2 text-sm font-semibold transition active:scale-95 ${k[0] === "=" ? "text-white" : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"}`}
            style={k[0] === "=" ? { background: accent } : undefined}>
            {k[0]}
          </button>
        ))}
      </div>
    </motion.div>
  );
}
