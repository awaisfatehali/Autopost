"use client";

import { Check, CircleAlert, Info, TriangleAlert } from "lucide-react";
import { Component, createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { reportNotice, setFeedbackBridge, type BridgeNotice, type ProgressHandle } from "../lib/feedback-bridge";
import { detailText, dismissCurrent, emptyFeedback, escapeCloses, popupLive, popupRole, pushNotice, updateCurrent, type FeedbackItem, type FeedbackState } from "../lib/feedback-queue";
import { Dialog } from "./ui/overlay";

type ConfirmInput = {
  title: string;
  message: string;
  next?: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
};

type NoticeInput = { title: string; message: string; next?: string; action?: BridgeNotice["action"]; code?: string; requestId?: string };

type FeedbackApi = {
  confirm: (input: ConfirmInput) => Promise<boolean>;
  success: (input: NoticeInput) => void;
  error: (input: NoticeInput) => void;
  warning: (input: NoticeInput) => void;
  info: (input: NoticeInput) => void;
  progress: (message: string) => ProgressHandle;
};

const FeedbackContext = createContext<FeedbackApi | null>(null);

const icons = {
  success: Check,
  error: CircleAlert,
  warning: TriangleAlert,
  info: Info,
  confirm: TriangleAlert,
  progress: Info,
};

export function useFeedback(): FeedbackApi {
  const value = useContext(FeedbackContext);
  if (value === null) {
    return {
      confirm: async () => false,
      success: (input) => reportNotice({ kind: "success", ...input }),
      error: (input) => reportNotice({ kind: "error", ...input }),
      warning: (input) => reportNotice({ kind: "warning", ...input }),
      info: (input) => reportNotice({ kind: "info", ...input }),
      progress: () => ({ update: () => undefined, finish: () => undefined }),
    };
  }
  return value;
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FeedbackState>(emptyFeedback);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const trigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setFeedbackBridge({
      push: (notice) => {
        rememberTrigger(trigger);
        setState((current) => pushNotice(current, toItem(notice)));
      },
      progress: (message) => openProgress(message, setState),
    });
    function onError(event: ErrorEvent) {
      event.preventDefault();
      reportNotice({ kind: "error", title: "Something went wrong", message: "Something went wrong on our side. Try again in a moment.", next: "Reload the page if this view stays blank.", code: "internal" });
    }
    function onRejection(event: PromiseRejectionEvent) {
      event.preventDefault();
      reportNotice({ kind: "error", title: "Something went wrong", message: "Something went wrong on our side. Try again in a moment.", next: "Try that action again.", code: "internal" });
    }
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      setFeedbackBridge(null);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  const api: FeedbackApi = {
    confirm: (input) => new Promise((resolve) => {
      rememberTrigger(trigger);
      setState((current) => pushNotice(current, Object.assign(toItem({ kind: "confirm", ...input, destructive: input.destructive !== false }), { resolve })));
    }),
    success: (input) => reportNotice({ kind: "success", ...input }),
    error: (input) => reportNotice({ kind: "error", ...input }),
    warning: (input) => reportNotice({ kind: "warning", ...input }),
    info: (input) => reportNotice({ kind: "info", ...input }),
    progress: (message) => openProgress(message, setState),
  };

  function close(result?: boolean) {
    const current = stateRef.current.current as HostItem | null;
    current?.resolve?.(result === true);
    const back = trigger.current;
    setState((value) => dismissCurrent(value));
    trigger.current = null;
    window.setTimeout(() => back?.focus(), 0);
  }

  return (
    <FeedbackContext.Provider value={api}>
      <FeedbackBoundary>{children}</FeedbackBoundary>
      <FeedbackHost key={state.current?.id ?? "closed"} item={state.current as HostItem | null} onClose={close} />
    </FeedbackContext.Provider>
  );
}

function rememberTrigger(trigger: { current: HTMLElement | null }) {
  if (trigger.current === null && document.activeElement instanceof HTMLElement) {
    trigger.current = document.activeElement;
  }
}

function openProgress(message: string, setState: (update: (current: FeedbackState) => FeedbackState) => void): ProgressHandle {
  const id = `progress-${Math.random().toString(16).slice(2)}`;
  setState((current) => pushNotice(current, { id, kind: "progress", title: "Working", message }));
  return {
    update: (next) => setState((current) => updateCurrent(current, id, next)),
    finish: () => setState((current) => current.current?.id === id ? dismissCurrent(current) : { current: current.current, queue: current.queue.filter((item) => item.id !== id) }),
  };
}

function toItem(notice: BridgeNotice): HostItem {
  return {
    id: `${notice.kind}-${notice.title}-${notice.message}`,
    kind: notice.kind,
    title: notice.title,
    message: notice.message,
    next: notice.next,
    code: notice.code,
    requestId: notice.requestId,
    action: notice.action,
    confirmLabel: notice.confirmLabel,
    cancelLabel: notice.cancelLabel,
    destructive: notice.destructive,
    resolve: notice.resolve,
  };
}

type HostItem = FeedbackItem & { resolve?: (value: boolean) => void };

function FeedbackHost({ item, onClose }: { item: HostItem | null; onClose: (result?: boolean) => void }) {
  const [details, setDetails] = useState(false);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (item === null || item.action !== undefined || (item.kind !== "success" && item.kind !== "info")) {
      return;
    }
    const timer = window.setTimeout(() => closeRef.current(), 3_000);
    return () => window.clearTimeout(timer);
  }, [item]);

  if (item === null) {
    return null;
  }
  const Icon = icons[item.kind];
  const dismissible = escapeCloses(item);
  return (
    <Dialog open title={item.title} className="feedback-dialog" role={popupRole(item.kind)} live={popupLive(item.kind)} dismissible={dismissible} onClose={() => { if (dismissible) onClose(false); }}>
      <div className="feedback-body">
        <Icon aria-hidden="true" size={22} />
        <div className="stack">
          <p>{item.message}</p>
          {item.next ? <p><strong>What to do next. </strong>{item.next}</p> : null}
          {item.kind === "confirm" ? (
            <div className="row feedback-actions">
              <button type="button" className="btn btn-secondary" autoFocus onClick={() => onClose(false)}>{item.cancelLabel ?? "Keep it"}</button>
              <button type="button" className={item.destructive ? "btn btn-destructive" : "btn btn-primary"} onClick={() => onClose(true)}>{item.confirmLabel ?? "Continue"}</button>
            </div>
          ) : null}
          {item.kind !== "confirm" && item.kind !== "progress" ? (
            <div className="row feedback-actions">
              {item.action?.href ? <a className="btn btn-primary" href={item.action.href}>{item.action.label}</a> : null}
              <button type="button" className="btn btn-secondary" autoFocus={item.kind === "error" || item.kind === "warning"} onClick={() => onClose()}>Close</button>
            </div>
          ) : null}
          {item.kind === "error" || item.kind === "warning" ? (
            <details onToggle={(event) => setDetails(event.currentTarget.open)}>
              <summary>Show details</summary>
              {details ? (
                <div className="stack">
                  <pre className="feedback-details">{detailText(item)}</pre>
                  <button type="button" className="btn btn-quiet" onClick={() => { void navigator.clipboard?.writeText(detailText(item)).then(() => setCopied(true)); }}>
                    {copied ? "Copied" : "Copy details"}
                  </button>
                </div>
              ) : null}
            </details>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}

export class FeedbackBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(): void {
    reportNotice({
      kind: "error",
      title: "Something went wrong",
      message: "Something went wrong on our side. Try again in a moment.",
      next: "Reload the page if this view stays blank.",
      code: "internal",
    });
  }

  render() {
    if (this.state.failed) {
      return <p>This page could not be shown. Reload it to continue.</p>;
    }
    return this.props.children;
  }
}
