"use client";

import { useEffect, useRef } from "react";

import { api } from "./api";

export function usePublishDue(active: boolean, dueKey: string): void {
  const sent = useRef("");
  useEffect(() => {
    if (!active || dueKey.length === 0 || sent.current === dueKey) {
      return;
    }
    sent.current = dueKey;
    void api("/api/autopost/due", "POST", {}, { silent: true, timeoutMs: 110_000 });
  }, [active, dueKey]);
}

export function dueKey(lines: readonly string[]): string {
  return lines.filter((line) => line.includes("is due")).join("|");
}
