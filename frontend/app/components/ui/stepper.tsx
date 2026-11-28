import { Check } from "lucide-react";
import type { FixPhase } from "./types";

const steps: { id: FixPhase; label: string }[] = [
  { id: "draft", label: "Draft" },
  { id: "approved", label: "Approved" },
  { id: "pr", label: "Pull request open" },
  { id: "merged", label: "Merged" },
  { id: "undone", label: "Undo" },
];

export function Stepper({ phase }: { phase: FixPhase }) {
  const current = steps.findIndex((step) => step.id === phase);
  return (
    <ol className="stepper" aria-label="Fix progress">
      {steps.map((step, index) => {
        const done = index < current;
        const active = index === current;
        const state = done ? "is-done" : active ? "is-current" : "";
        return (
          <li key={step.id} className={`step ${state}`} aria-current={active ? "step" : undefined}>
            <div className="step-track">
              <span className="step-box" aria-hidden="true">{done ? <Check size={14} /> : null}</span>
              {index < steps.length - 1 ? <span className="step-rule" /> : null}
            </div>
            <span>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
