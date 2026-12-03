import type { ReactNode } from "react";

import { StatusChip } from "./ui/status";

export function Pill({ tone, children }: { tone: "attention" | "improve" | "good"; children: ReactNode }) {
  return <StatusChip tone={tone}>{children}</StatusChip>;
}