import type { ReactNode } from "react";
import { StatusChip } from "./ui/status";

export function Soon({ title, body, icon }: { title: string; body: string; icon: ReactNode }) {
  return (
    <section className="dash-card planned">
      <div className="planned-icon" aria-hidden="true">{icon}</div>
      <div>
        <div className="row">
          <h1>{title}</h1>
          <StatusChip tone="unknown" mark={false}>Coming soon</StatusChip>
        </div>
        <p>{body}</p>
      </div>
    </section>
  );
}
