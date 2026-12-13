"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { api, errorMessage } from "../../lib/api";
import { useFeedback } from "../feedback";
import { FixReview, type FixView } from "../fix-review";
import { Button } from "../ui/button";
import { ArticleReview, type ReviewDraft } from "./article-review";
import { LoadingSpinner } from "../ui/loading-spinner";

type Draft = ReviewDraft & { chip: string; failure: string | null; fixId: string | null };

export function WriteArticlePage() {
  const params = useSearchParams();
  const router = useRouter();
  const feedback = useFeedback();
  const topic = params.get("topic")?.trim() ?? "";
  const draftId = params.get("draft")?.trim() ?? "";
  const [draft, setDraft] = useState<Draft | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<FixView | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (topic.length === 0) {
      router.replace("/blog");
      return;
    }
    let stop = false;
    void (async () => {
      let id = draftId;
      if (id.length === 0) {
        const created = await api("/api/blog/drafts", "POST", { topic, pageType: "post" }, { silent: true });
        if (stop) return;
        const next = readDraft(created.data);
        if (!created.ok || next === null) {
          setPhase("error");
          setMessage(errorMessage(created.data, "The article could not be started. Try again."));
          return;
        }
        id = next.draftId;
        setDraft(next);
        router.replace(`/blog/write?topic=${encodeURIComponent(topic)}&draft=${encodeURIComponent(id)}`);
        if (next.chip === "failed") {
          setPhase("error");
          setMessage(failureLine(next.failure));
          return;
        }
        if (ready(next.chip)) {
          setPhase("ready");
          return;
        }
      }
      while (!stop) {
        const result = await api("/api/blog", "GET", undefined, { silent: true });
        if (stop) return;
        const rows = readDrafts(result.data);
        const match = rows?.find((item) => item.draftId === id) ?? null;
        if (!result.ok || match === null) {
          setPhase("error");
          setMessage(errorMessage(result.data, "The article could not be loaded. Try again."));
          return;
        }
        setDraft(match);
        if (match.chip === "failed") {
          setPhase("error");
          setMessage(failureLine(match.failure));
          return;
        }
        if (ready(match.chip)) {
          setPhase("ready");
          return;
        }
        setPhase("loading");
        await wait(4000);
      }
    })();
    return () => {
      stop = true;
    };
  }, [topic, draftId, router, attempt]);

  async function save(patch: Record<string, unknown>) {
    if (draft === null) return;
    const result = await api("/api/blog/drafts", "PUT", { draftId: draft.draftId, ...patch }, { success: { title: "Draft saved", message: "The draft is saved.", next: "Approve it when you are ready for a pull request." } });
    const saved = readDraft(result.data);
    if (!result.ok || saved === null) return;
    setDraft(saved);
  }

  async function publish() {
    if (draft === null) return;
    setBusy(true);
    const result = await api("/api/blog/publish", "POST", { draftId: draft.draftId }, { progress: "Preparing the draft for review.", success: { title: "Draft is ready to review", message: "The draft is ready.", next: "Approve it, then open a pull request." } });
    setBusy(false);
    if (!result.ok || typeof result.data !== "object" || result.data === null || !("fixId" in result.data) || typeof result.data.fixId !== "string") return;
    const fix = await api(`/api/fixes?fixId=${result.data.fixId}`, "GET");
    if (fix.status === 200 && typeof fix.data === "object" && fix.data !== null && "fix" in fix.data && isFix(fix.data.fix)) {
      setReview(fix.data.fix);
    }
  }

  function retry() {
    setDraft(null);
    setPhase("loading");
    if (draftId.length > 0) router.replace(`/blog/write?topic=${encodeURIComponent(topic)}`);
    setAttempt((value) => value + 1);
  }

  return (
    <div className="studio-shell">
      <Link href="/blog" className="text-sm font-medium text-[var(--primary)]">Back</Link>
      {phase === "loading" ? <LoadingSpinner label="Writing article…" detail={topic} /> : null}
      {phase === "error" ? (
        <div className="flex flex-col items-start gap-3">
          <p className="m-0 text-sm">{message}</p>
          <Button type="button" variant="secondary" onClick={retry}>Retry</Button>
        </div>
      ) : null}
      {phase === "ready" && draft !== null ? (
        <ArticleReview
          draft={draft}
          busy={busy}
          posted={draft.chip === "merged"}
          onPatch={(patch) => setDraft((current) => current === null ? current : { ...current, ...patch })}
          onSave={(patch) => void save(patch)}
          onRegenerate={() => {
            setBusy(true);
            void api("/api/blog/drafts", "POST", { topic: draft.topic, pageType: draft.pageType || "post" }, { progress: "Starting the draft.", success: { title: "Draft started", message: "The draft is being written.", next: "This page updates when it is ready to review." } }).then((result) => {
              setBusy(false);
              const next = readDraft(result.data);
              if (!result.ok || next === null) return;
              router.replace(`/blog/write?topic=${encodeURIComponent(topic)}&draft=${encodeURIComponent(next.draftId)}`);
            });
          }}
          onPublish={() => {
            if (draft.scheduled === true) {
              void publish();
              return;
            }
            void feedback.confirm({ title: "Send this draft for review?", message: "This prepares the draft and opens the pull request review.", next: "You still approve it before it is added to the site.", confirmLabel: "Review changes", cancelLabel: "Keep editing", destructive: false }).then((yes) => { if (yes) void publish(); });
          }}
        />
      ) : null}
      {review !== null ? <FixReview fix={review} repo="" open publishLabel="Add to website" onClose={() => setReview(null)} onChange={(fix) => { setReview(fix); if (fix.state === "merged" && draft !== null) setDraft({ ...draft, chip: "merged", fixId: fix.fixId }); }} /> : null}
    </div>
  );
}

function ready(chip: string): boolean {
  return chip !== "researching" && chip !== "drafting";
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

function failureLine(failure: string | null): string {
  if (failure === null || failure.length === 0 || failure === "The model request failed.") {
    return "The writing step did not finish. Nothing was saved. Try again.";
  }
  return failure;
}

function readDrafts(data: unknown): Draft[] | null {
  if (typeof data !== "object" || data === null || !("drafts" in data) || !Array.isArray(data.drafts)) return null;
  return data.drafts.flatMap((item) => {
    const draft = asDraft(item);
    return draft === null ? [] : [draft];
  });
}

function readDraft(data: unknown): Draft | null {
  if (typeof data !== "object" || data === null || !("draft" in data)) return null;
  return asDraft(data.draft);
}

function asDraft(value: unknown): Draft | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.draftId !== "string" || typeof row.chip !== "string") return null;
  return {
    draftId: row.draftId,
    topic: typeof row.topic === "string" ? row.topic : "",
    pageType: typeof row.pageType === "string" ? row.pageType : "post",
    chip: row.chip,
    title: typeof row.title === "string" ? row.title : "",
    description: typeof row.description === "string" ? row.description : "",
    slug: typeof row.slug === "string" ? row.slug : "",
    h1: typeof row.h1 === "string" ? row.h1 : "",
    bodyHtml: typeof row.bodyHtml === "string" ? row.bodyHtml : "",
    sources: Array.isArray(row.sources) ? row.sources.flatMap(readSource) : [],
    questions: Array.isArray(row.questions) ? row.questions.filter((item): item is string => typeof item === "string") : [],
    claims: Array.isArray(row.claims) ? row.claims.flatMap(readClaim) : [],
    checks: Array.isArray(row.checks) ? row.checks.flatMap(readCheck) : [],
    similarity: isSimilarity(row.similarity) ? row.similarity : null,
    linkWarning: typeof row.linkWarning === "string" ? row.linkWarning : null,
    reviewed: row.reviewed === true,
    scheduled: row.scheduled === true,
    failure: typeof row.failure === "string" ? row.failure : null,
    fixId: typeof row.fixId === "string" ? row.fixId : null,
  };
}

function readSource(value: unknown): Draft["sources"] {
  if (typeof value !== "object" || value === null || !("url" in value) || typeof value.url !== "string") return [];
  const row = value as Record<string, unknown>;
  return [{ url: row.url as string, fetchedAt: typeof row.fetchedAt === "string" ? row.fetchedAt : "", quote: typeof row.quote === "string" ? row.quote : "" }];
}

function readClaim(value: unknown): Draft["claims"] {
  if (typeof value !== "object" || value === null || !("text" in value) || typeof value.text !== "string") return [];
  const row = value as Record<string, unknown>;
  return [{ text: row.text as string, kind: typeof row.kind === "string" ? row.kind : "", confirmed: row.confirmed === true }];
}

function readCheck(value: unknown): Draft["checks"] {
  if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "string" || !("message" in value) || typeof value.message !== "string") return [];
  const row = value as Record<string, unknown>;
  return [{ id: row.id as string, ok: row.ok === true, blocking: row.blocking === true, message: row.message as string }];
}

function isSimilarity(value: unknown): value is NonNullable<Draft["similarity"]> {
  return typeof value === "object" && value !== null && "score" in value && typeof value.score === "number" && "message" in value && typeof value.message === "string";
}

function isFix(value: unknown): value is FixView {
  return typeof value === "object" && value !== null && "fixId" in value;
}
