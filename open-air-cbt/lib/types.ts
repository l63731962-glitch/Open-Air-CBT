export type ExamType = "utme" | "waec";
export type Mode = "jamb" | "waec" | "topic";
export type Letter = "A" | "B" | "C" | "D";

export interface Question {
  id: string;
  subject: string;
  question: string;
  options: Record<Letter, string>;
  answer: Letter;
  topic?: string;
  difficulty?: string;
  year?: number;
  image?: string;
}

export interface Session {
  id: string;
  mode: Mode;
  examType: ExamType;
  subjects: string[];
  questions: Question[];
  answers: Record<string, Letter>;
  flagged: Record<string, boolean>;
  current: number;
  startedAt: number;
  endsAt: number;
  remaining: number;
  durationSec: number;
  source: "aloc" | "mock";
}

export interface SubjectStat { subject: string; correct: number; total: number; score: number }

export interface ExamResult {
  id: string;
  mode: Mode;
  examType: ExamType;
  finishedAt: number;
  durationUsed: number;
  subjects: SubjectStat[];
  total: number;
  max: number;
  percent: number;
  topics: Record<string, { correct: number; total: number }>;
  questions: Question[];
  answers: Record<string, Letter>;
  flagged: Record<string, boolean>;
  synced: boolean;
}

export interface Explanation { explanation: string; commonMistake?: string; relatedTopics: string[] }
