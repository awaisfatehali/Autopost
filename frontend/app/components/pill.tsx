"use client";

import { CircleAlert, CircleCheck, Info } from "lucide-react";
import type { ReactNode } from "react";

export function Pill({ tone, children }: { tone: "attention" | "improve" | "good"; children: ReactNode }) {
  const Icon = tone === "attention" ? CircleAlert : tone === "good" ? CircleCheck : Info;
  return (
    <span className={tone === "improve" ? "pill" : `pill ${tone}`}>
      <Icon aria-hidden="true" size={16} />
      {children}
    </span>
  );
}
