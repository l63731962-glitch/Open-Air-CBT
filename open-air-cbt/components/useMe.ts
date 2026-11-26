"use client";
import { useEffect, useState } from "react";
import { loadMe } from "@/lib/me";
import type { Me } from "@/lib/plan";

export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { loadMe().then((m) => { setMe(m); setLoaded(true); }); }, []);
  return { me, loaded };
}
