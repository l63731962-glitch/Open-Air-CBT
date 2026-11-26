// SERVER ONLY. The API key never reaches the browser.
import type { Explanation, Letter, Question } from "./types";

const BASE = process.env.ALOC_API_BASE ?? "https://dev.aloc.com.ng/api/v1";
const L: Letter[] = ["A", "B", "C", "D"];

export const hasKey = () => {
  const k = process.env.ALOC_API_KEY;
  return !!k && k !== "your_api_key_here";
};

async function alocFetch(path: string, params: Record<string, string | undefined> = {}) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { "X-API-Key": process.env.ALOC_API_KEY!, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`ALOC ${res.status}`);
  return res.json();
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function normalize(raw: any, fallbackSubject: string): Question | null {
  if (!raw) return null;
  const text = raw.question ?? raw.text ?? raw.body;
  if (!text) return null;
  const o = raw.options ?? raw.option ?? {};
  const options = { A: "", B: "", C: "", D: "" } as Record<Letter, string>;
  if (Array.isArray(o)) o.forEach((v: any, i: number) => { if (i < 4) options[L[i]] = typeof v === "string" ? v : v?.text ?? v?.value ?? ""; });
  else for (const l of L) options[l] = String(o[l] ?? o[l.toLowerCase()] ?? "");
  const answer = String(raw.answer ?? raw.correctAnswer ?? raw.correct ?? "").trim().toUpperCase().charAt(0) as Letter;
  if (!L.includes(answer)) return null;
  const t = Array.isArray(raw.topic) ? raw.topic[0] : raw.topic;
  return {
    id: String(raw.id ?? raw._id),
    subject: String(raw.subject?.slug ?? raw.subject ?? fallbackSubject).toLowerCase(),
    question: String(text),
    options,
    answer,
    topic: typeof t === "string" ? t : t?.name ?? raw.section ?? undefined,
    difficulty: raw.difficulty ?? raw.difficultyRating ?? undefined,
    year: raw.examyear ? Number(raw.examyear) : raw.year ? Number(raw.year) : undefined,
    image: raw.image || undefined,
  };
}

const shuffle = <T,>(a: T[]) => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };

export async function fetchQuestions(p: { examType: string; subject: string; year?: string; topic?: string; limit: number }) {
  const json = await alocFetch("/questions", { examType: p.examType, subject: p.subject, year: p.year, topic: p.topic, limit: String(p.limit) });
  const list: any[] = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : json.data?.questions ?? json.questions ?? [];
  const out = list.map((r) => normalize(r, p.subject)).filter((q): q is Question => !!q);
  return shuffle(out).slice(0, p.limit);
}

export async function fetchExplanation(id: string): Promise<Explanation> {
  const json = await alocFetch(`/questions/${encodeURIComponent(id)}/explain`);
  const d = json.data ?? json;
  return {
    explanation: String(d.explanation ?? ""),
    commonMistake: d.commonMistake ?? undefined,
    relatedTopics: (d.relatedTopics ?? []).map((t: any) => (typeof t === "string" ? t : t?.name)).filter(Boolean),
  };
}
