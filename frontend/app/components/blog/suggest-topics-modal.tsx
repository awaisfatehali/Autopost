"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef } from "react";

import { Button } from "../ui/button";
import { LoadingSpinner } from "../ui/loading-spinner";
import { TopicList } from "./topic-list";
import { useSuggestTopics } from "./use-suggest-topics";

export function SuggestTopicsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <SuggestTopicsDialog onClose={onClose} />;
}

function SuggestTopicsDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const { status, topics, message, retry } = useSuggestTopics();

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const root = dialogRef.current;
    if (root === null) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => Array.from(root.querySelectorAll<HTMLElement>("button, a, input, textarea, select, [tabindex]:not([tabindex='-1'])"));
    focusable()[0]?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  function write(topic: string) {
    closeRef.current();
    router.push(`/blog/write?topic=${encodeURIComponent(topic)}`);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeRef.current();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[80vh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="m-0 text-lg">Suggested topics</h2>
          <button type="button" className="btn btn-quiet min-h-11 min-w-11" aria-label="Close" onClick={() => closeRef.current()}>
            <X aria-hidden="true" size={16} />
          </button>
        </div>
        {status === "loading" ? <LoadingSpinner label="Doing market research for topics…" /> : null}
        {status === "ready" ? <TopicList topics={topics} onWrite={write} /> : null}
        {status === "empty" ? (
          <div className="flex flex-col items-start gap-3">
            <p className="m-0 text-sm">No topics found, try again</p>
            <Button type="button" variant="secondary" onClick={retry}>Retry</Button>
          </div>
        ) : null}
        {status === "error" ? (
          <div className="flex flex-col items-start gap-3">
            <p className="m-0 text-sm">{message}</p>
            <Button type="button" variant="secondary" onClick={retry}>Retry</Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
