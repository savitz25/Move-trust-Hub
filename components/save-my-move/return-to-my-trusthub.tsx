"use client";

import { useEffect, useState } from "react";
import { safeCentralReturn } from "@/lib/save-my-move/central-return";

const STORAGE_KEY = "mth-central-return";

function remember(value: string | null | undefined, runtime: string): string | null {
  const safe = safeCentralReturn(value, runtime);
  if (!safe || typeof window === "undefined") return safe;
  sessionStorage.setItem(STORAGE_KEY, safe);
  return safe;
}

export function ReturnToMyTrustHub({ href, runtime = "production" }: { href?: string | null; runtime?: string }) {
  const [target, setTarget] = useState<string | null>(safeCentralReturn(href, runtime));

  useEffect(() => {
    const fromQuery = safeCentralReturn(new URLSearchParams(window.location.search).get("mth_return"), runtime);
    const chosen = remember(href, runtime) ?? remember(fromQuery, runtime);
    if (chosen) {
      setTarget(chosen);
      return;
    }
    setTarget(safeCentralReturn(sessionStorage.getItem(STORAGE_KEY), runtime));
  }, [href, runtime]);

  if (!target) return null;
  return (
    <p className="mb-4 text-sm">
      <a className="font-semibold text-primary underline-offset-4 hover:underline" href={target}>
        Return to My TrustHub
      </a>
    </p>
  );
}
