export type FeedbackKind = "success" | "error" | "warning" | "info" | "confirm" | "progress";

export type FeedbackAction = { label: string; href?: string };

export type FeedbackItem = {
  id: string;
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
};

export type FeedbackState = { current: FeedbackItem | null; queue: FeedbackItem[] };

export const QUEUE_CAP = 4;

export function emptyFeedback(): FeedbackState {
  return { current: null, queue: [] };
}

export function sameNotice(left: FeedbackItem, right: FeedbackItem): boolean {
  return left.kind === right.kind && left.title === right.title && left.message === right.message;
}

export function pushNotice(state: FeedbackState, item: FeedbackItem): FeedbackState {
  if (state.current !== null && sameNotice(state.current, item)) {
    return state;
  }
  if (state.queue.some((queued) => sameNotice(queued, item))) {
    return state;
  }
  if (item.kind === "error" && state.current?.kind === "success") {
    return { current: item, queue: state.queue };
  }
  if (state.current === null) {
    return { current: item, queue: state.queue };
  }
  const queue = [...state.queue, item].slice(-QUEUE_CAP);
  return { current: state.current, queue };
}

export function updateCurrent(state: FeedbackState, id: string, message: string): FeedbackState {
  if (state.current?.id !== id) {
    return state;
  }
  return { current: { ...state.current, message }, queue: state.queue };
}

export function dismissCurrent(state: FeedbackState): FeedbackState {
  const [next, ...queue] = state.queue;
  return { current: next ?? null, queue };
}

export function autoCloseMs(item: FeedbackItem): number | null {
  if ((item.kind === "success" || item.kind === "info") && item.action === undefined) {
    return 3_000;
  }
  return null;
}

export function popupRole(kind: FeedbackKind): "alertdialog" | "status" {
  if (kind === "error" || kind === "warning" || kind === "confirm") {
    return "alertdialog";
  }
  return "status";
}

export function popupLive(kind: FeedbackKind): "polite" | "assertive" | undefined {
  if (kind === "success" || kind === "info" || kind === "progress") {
    return "polite";
  }
  return undefined;
}

export function escapeCloses(item: FeedbackItem): boolean {
  if (item.kind === "confirm" && item.destructive === true) {
    return false;
  }
  if (item.kind === "progress") {
    return false;
  }
  return true;
}

export function detailText(item: FeedbackItem): string {
  return [`Code: ${item.code ?? "none"}`, `Reference: ${item.requestId ?? "none"}`].join("\n");
}

export function validationTitle(count: number): string {
  return `Please fix ${count} ${count === 1 ? "thing" : "things"}`;
}
