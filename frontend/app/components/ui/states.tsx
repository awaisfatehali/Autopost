import type { ReactNode } from "react";
import { Button } from "./button";

export function SkeletonBlock() {
  return (
    <div className="skeleton-stack" aria-hidden="true">
      <div className="skeleton lg" />
      <div className="skeleton md" />
      <div className="skeleton" />
      <div className="skeleton sm" />
      <div className="skeleton md" />
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

export function ErrorState({ title, children, onRetry }: { title: string; children: string; onRetry?: () => void }) {
  return (
    <div className="error-state" role="alert">
      <h2>{title}</h2>
      <p>{children}</p>
      {onRetry ? <Button type="button" variant="secondary" onClick={onRetry}>Reload this page</Button> : null}
    </div>
  );
}
