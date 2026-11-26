"use client";
import { useSearchParams } from "next/navigation";
import ResultsView from "./ResultsView";

export default function ResultsRoute() {
  return <ResultsView id={useSearchParams().get("id")} />;
}
