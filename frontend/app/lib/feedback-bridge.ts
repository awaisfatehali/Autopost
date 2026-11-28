import type { FeedbackAction, FeedbackKind } from "./feedback-queue";

export type BridgeNotice = {
  kind: FeedbackKind;
  title: string;
  message: string;
  next?: string;
  code?: string;
  requestId?: string;
  action?: FeedbackAction;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  resolve?: (value: boolean) => void;
};

export type ProgressHandle = { update: (message: string) => void; finish: () => void };

type Bridge = {
  push: (notice: BridgeNotice) => void;
  progress: (message: string) => ProgressHandle;
};

let bridge: Bridge | null = null;
const waiting: BridgeNotice[] = [];

export function setFeedbackBridge(next: Bridge | null): void {
  bridge = next;
  if (next === null) {
    return;
  }
  while (waiting.length > 0) {
    const notice = waiting.shift();
    if (notice !== undefined) {
      next.push(notice);
    }
  }
}

export function reportNotice(notice: BridgeNotice): void {
  if (bridge === null) {
    waiting.push(notice);
    return;
  }
  bridge.push(notice);
}

export function reportProgress(message: string): ProgressHandle {
  if (bridge === null) {
    return { update: () => undefined, finish: () => undefined };
  }
  return bridge.progress(message);
}
