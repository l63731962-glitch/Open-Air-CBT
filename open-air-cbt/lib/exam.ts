import type { ExamResult, Letter, Session, SubjectStat } from "./types";

export const SUBJECTS = [
  { slug: "english", label: "Use of English" },
  { slug: "mathematics", label: "Mathematics" },
  { slug: "physics", label: "Physics" },
  { slug: "chemistry", label: "Chemistry" },
  { slug: "biology", label: "Biology" },
  { slug: "economics", label: "Economics" },
  { slug: "government", label: "Government" },
  { slug: "literature", label: "Literature in English" },
];
export const subjectLabel = (s: string) => SUBJECTS.find((x) => x.slug === s)?.label ?? s;
export const YEARS = Array.from({ length: 2025 - 1988 + 1 }, (_, i) => 2025 - i);
export const LETTERS: Letter[] = ["A", "B", "C", "D"];

export const TOPICS: Record<string, string[]> = {
  english: ["Comprehension", "Lexis and Structure", "Oral English", "Grammar: Concord", "Summary"],
  mathematics: ["Algebra", "Logarithms", "Coordinate Geometry", "Trigonometry", "Statistics", "Mensuration"],
  physics: ["Mechanics", "Kinematics", "Waves and Optics", "Electricity", "Heat"],
  chemistry: ["Atomic Structure", "Acids, Bases and Salts", "Reactions of Metals", "Organic Chemistry"],
  biology: ["Cell Biology", "Human Physiology", "Nutrition in Plants", "Genetics", "Ecology"],
  economics: ["Basic Concepts", "Demand and Supply", "Money and Banking", "Public Finance"],
  government: ["Basic Concepts", "Nigerian Constitutional Development", "Organs of Government"],
  literature: ["Poetry", "Drama", "Prose", "Literary Devices"],
};

export const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);

export function formatTime(sec: number) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

export function waecGrade(pct: number) {
  const g: [number, string][] = [[75, "A1"], [70, "B2"], [65, "B3"], [60, "C4"], [55, "C5"], [50, "C6"], [45, "D7"], [40, "E8"]];
  return g.find(([min]) => pct >= min)?.[1] ?? "F9";
}

export function gradeSession(s: Session): ExamResult {
  const subjects: SubjectStat[] = s.subjects.map((subject) => {
    const qs = s.questions.filter((q) => q.subject === subject);
    const correct = qs.filter((q) => s.answers[q.id] === q.answer).length;
    return { subject, correct, total: qs.length, score: qs.length ? (correct / qs.length) * 100 : 0 };
  });
  const topics: ExamResult["topics"] = {};
  for (const q of s.questions) {
    const key = `${subjectLabel(q.subject)}::${q.topic || "General"}`;
    const t = (topics[key] ??= { correct: 0, total: 0 });
    t.total++;
    if (s.answers[q.id] === q.answer) t.correct++;
  }
  const jamb = s.mode === "jamb";
  const correct = subjects.reduce((a, x) => a + x.correct, 0);
  const total = subjects.reduce((a, x) => a + x.total, 0);
  const score = jamb ? Math.round(subjects.reduce((a, x) => a + x.score, 0)) : Math.round(total ? (correct / total) * 100 : 0);
  const max = jamb ? subjects.length * 100 : 100;
  return {
    id: s.id, mode: s.mode, examType: s.examType, finishedAt: Date.now(),
    durationUsed: Math.max(0, s.durationSec - s.remaining),
    subjects, total: score, max, percent: max ? (score / max) * 100 : 0, topics,
    questions: s.questions, answers: s.answers, flagged: s.flagged, synced: false,
  };
}

const dayKey = (t: number) => new Date(t).toLocaleDateString("en-CA");
export function streakOf(results: { finishedAt: number }[]) {
  const days = new Set(results.map((r) => dayKey(r.finishedAt)));
  const d = new Date();
  if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d.getTime()))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
