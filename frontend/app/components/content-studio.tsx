"use client";

import { useEffect, useState } from "react";

import { api, errorMessage } from "../lib/api";
import { ArticleReview } from "./blog/article-review";
import { SuggestTopicsModal } from "./blog/suggest-topics-modal";
import { useFeedback } from "./feedback";
import { Button, ButtonLink } from "./ui/button";
import { LoadingSpinner } from "./ui/loading-spinner";
import { EmptyState, ErrorState } from "./ui/states";
import { StatusChip } from "./ui/status";
import { FixReview, type FixView } from "./fix-review";
import { NewPagesForm } from "./new-pages-form";

type Source = { url: string; fetchedAt: string; quote: string };
type Claim = { text: string; kind: string; confirmed: boolean };
type Check = { id: string; ok: boolean; blocking: boolean; message: string };
type Draft = {
  draftId: string;
  kind: "blog" | "page";
  pageType: string;
  topic: string;
  chip: string;
  title: string;
  description: string;
  slug: string;
  h1: string;
  bodyHtml: string;
  sources: Source[];
  questions?: string[];
  claims: Claim[];
  checks: Check[];
  similarity: { score: number; level: string; message: string } | null;
  linkWarning: string | null;
  reviewed: boolean;
  scheduled?: boolean;
  failure: string | null;
  fixId: string | null;
};
type Payload = { drafts?: Draft[]; services?: string[]; areas?: string[]; topics?: string[]; draft?: Draft; fixId?: string; fix?: FixView };

export function ContentStudio({ kind }: { kind: "blog" | "page" }) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [topic, setTopic] = useState("");
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<FixView | null>(null);
  const [pane, setPane] = useState<"write" | "preview">("write");
  const feedback = useFeedback();
  const path = kind === "blog" ? "/api/blog" : "/api/pages";

  useEffect(() => {
    let cancel = false;
    void (async () => {
      const result = await api(path, "GET");
      if (cancel) {
        return;
      }
      if (result.status !== 200 || !isPayload(result.data)) {
        setFailed(errorMessage(result.data, "The drafts could not be loaded."));
        setLoading(false);
        return;
      }
      setDrafts(result.data.drafts ?? []);
      setFailed("");
      setLoading(false);
    })();
    return () => {
      cancel = true;
    };
  }, [path]);

  useEffect(() => {
    if (!drafts.some((draft) => draft.chip === "researching" || draft.chip === "drafting" || draft.chip === "approved" || draft.chip === "pull request open")) {
      return;
    }
    let cancel = false;
    const timer = window.setInterval(() => {
      void (async () => {
        const result = await api(path, "GET");
        if (cancel || result.status !== 200 || !isPayload(result.data)) {
          return;
        }
        setDrafts(result.data.drafts ?? []);
      })();
    }, 4000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [drafts, path]);

  async function refresh() {
    const result = await api(path, "GET");
    if (result.status !== 200 || !isPayload(result.data)) {
      setFailed(errorMessage(result.data, "The drafts could not be loaded."));
      setLoading(false);
      return;
    }
    setDrafts(result.data.drafts ?? []);
    setFailed("");
    setLoading(false);
  }

  const current = drafts.find((draft) => draft.draftId === selected) ?? null;

  function openDraft(draftId: string) {
    setSelected(draftId);
    window.setTimeout(() => document.getElementById("written-draft")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  async function write(value: string, type?: string) {
    setBusy(true);
    const result = await api(`${path}/drafts`, "POST", { topic: value, pageType: kind === "blog" ? "post" : type ?? "service" }, { progress: "Starting the draft.", success: { title: "Draft started", message: "The draft is being written.", next: "This page updates when it is ready to review." } });
    setBusy(false);
    if (!result.ok || !isPayload(result.data) || result.data.draft === undefined) {
      return;
    }
    setSelected(result.data.draft.draftId);
    await refresh();
  }

  async function save(patch: Record<string, unknown>) {
    if (current === null) return;
    const result = await api(`${path}/drafts`, "PUT", { draftId: current.draftId, ...patch }, { success: { title: "Draft saved", message: "The draft is saved.", next: "Approve it when you are ready for a pull request." } });
    if (!result.ok || !isPayload(result.data) || result.data.draft === undefined) {
      return;
    }
    const saved = result.data.draft;
    setDrafts((rows) => rows.map((row) => row.draftId === saved.draftId ? saved : row));
  }

  async function publish() {
    if (current === null) return;
    setBusy(true);
    const result = await api(`${path}/publish`, "POST", { draftId: current.draftId }, { progress: "Preparing the draft for review.", success: { title: "Draft is ready to review", message: "The draft is ready.", next: "Approve it, then open a pull request." } });
    setBusy(false);
    if (!result.ok || !isPayload(result.data) || result.data.fixId === undefined) {
      return;
    }
    const fix = await api(`/api/fixes?fixId=${result.data.fixId}`, "GET");
    if (fix.status === 200 && isPayload(fix.data) && fix.data.fix !== undefined) {
      setReview(fix.data.fix);
    }
    await refresh();
  }

  if (loading) {
    return (
      <div className="studio-shell" aria-busy="true">
        <LoadingSpinner label="Loading drafts" />
      </div>
    );
  }

  return (
    <div className="studio-shell">
      <header className="dash-head">
        <div>
          <h1>{kind === "blog" ? "Blog" : "New pages"}</h1>
          <p className="dash-meta">{kind === "blog" ? "Write a short article, check the facts, then send it to the site." : "Add a page visitors can find. You review it before it goes live."}</p>
        </div>
        <div className="row">
          {kind === "blog" ? <ButtonLink href="/settings#blog-schedule">Schedule AutoPost</ButtonLink> : null}
          <StatusChip tone="unknown" mark={false}>{kind === "blog" ? "Blog" : "New page"}</StatusChip>
        </div>
      </header>
      <ol className="progress-row" aria-label="Writing progress">
        {["Writing", "Ready to review", "Waiting to publish", "Complete"].map((label) => {
          const currentLabel = current === null ? "" : statusLabel(current.chip);
          const order = ["Writing", "Ready to review", "Waiting to publish", "Complete"];
          const at = order.indexOf(currentLabel);
          const index = order.indexOf(label);
          const state = at < 0 ? "" : index < at ? "is-done" : index === at ? "is-current" : "";
          return <li key={label} className={state} aria-current={index === at ? "step" : undefined}>{label}</li>;
        })}
      </ol>
      {failed.length > 0 ? <ErrorState title="The drafts could not be loaded" onRetry={() => void refresh()}>{failed}</ErrorState> : null}
      <div className="studio-tabs" role="tablist" aria-label="Editor or preview">
        <button type="button" className="btn btn-secondary btn-sm" aria-pressed={pane === "write"} onClick={() => setPane("write")}>Write</button>
        <button type="button" className="btn btn-secondary btn-sm" aria-pressed={pane === "preview"} onClick={() => setPane("preview")}>Preview</button>
      </div>
      <div className={current === null ? "studio-panes is-idle" : pane === "preview" ? "studio-panes is-preview" : "studio-panes is-write"}>
      {kind === "page" ? (
        <NewPagesForm drafts={drafts} busy={busy} onWrite={(topic, type) => void write(topic, type)} onOpen={openDraft} />
      ) : (
        <section className="panel stack compact-form">
          <h2>Start an article</h2>
          <p className="quiet">Ask for ideas, or type your own topic.</p>
          <form className="topic-row" onSubmit={(event) => { event.preventDefault(); if (topic.trim().length > 1) void write(topic.trim()); }}>
            <Button type="button" size="sm" onClick={() => setSuggestOpen(true)}>Suggest 5 topics</Button>
            <span className="topic-or">or</span>
            <label className="field topic-field">
              <span className="sr-only">Your topic</span>
              <input value={topic} placeholder="Your topic" onChange={(event) => setTopic(event.target.value)} />
            </label>
            <Button type="submit" size="sm" disabled={busy || topic.trim().length < 2}>Write this</Button>
          </form>
          <SuggestTopicsModal open={suggestOpen} onClose={() => setSuggestOpen(false)} />
        </section>
      )}
      <section className="stack">
        <h2>{kind === "blog" ? "Your articles" : "Pages in progress"}</h2>
        {failed.length === 0 && drafts.length === 0 ? <EmptyState title={kind === "blog" ? "No articles yet" : "No pages in progress"}>{kind === "blog" ? "Suggest a topic or type one to start an article." : "Choose a page to start one."}</EmptyState> : null}
        {drafts.length > 0 ? (
          <div className="ledger-wrap">
            <table className="ledger data-table">
              <thead><tr><th scope="col">{kind === "blog" ? "Article" : "Page"}</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
              <tbody>
                {drafts.map((draft) => (
                  <tr key={draft.draftId}>
                    <th scope="row" data-label={kind === "blog" ? "Article" : "Page"}>{draft.topic}</th>
                    <td data-label="Status">
                      <StatusChip tone={toneOf(draft.chip)}>{statusLabel(draft.chip)}</StatusChip>
                      {draft.chip === "failed" ? <p className="quiet">{failureLine(draft.failure)}</p> : null}
                    </td>
                    <td data-label="Action"><Button variant="secondary" onClick={() => openDraft(draft.draftId)}>Open</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
      {current !== null && current.chip === "failed" ? (
        <section id="written-draft" className="panel stack">
          <h2>This page was not written</h2>
          <p>{failureLine(current.failure)}</p>
          <Button disabled={busy} onClick={() => void write(current.topic, current.pageType)}>Try again</Button>
        </section>
      ) : null}
      {current !== null && current.chip !== "researching" && current.chip !== "drafting" && current.chip !== "failed" ? (
        <ArticleReview
          draft={current}
          busy={busy}
          posted={current.chip === "merged"}
          onPatch={(patch) => setDrafts(update(current.draftId, patch))}
          onSave={(patch) => void save(patch)}
          onRegenerate={() => void write(current.topic, current.pageType)}
          onPublish={() => {
            if (current.scheduled === true) {
              void publish();
              return;
            }
            void feedback.confirm({ title: "Send this draft for review?", message: "This prepares the draft and opens the pull request review.", next: "You still approve it before it is added to the site.", confirmLabel: "Review changes", cancelLabel: "Keep editing", destructive: false }).then((yes) => { if (yes) void publish(); });
          }}
        />
      ) : null}
      {current !== null && (current.chip === "researching" || current.chip === "drafting") ? (
        <section id="written-draft" className="dash-card" aria-busy="true">
          <LoadingSpinner label="Writing this draft" detail="This draft is still being written. The page updates when it is ready." />
        </section>
      ) : null}
      {current?.failure && current.chip !== "failed" ? <ErrorState title="The draft failed">{current.failure}</ErrorState> : null}
      {notice.length > 0 ? <p role="status">{notice}</p> : null}
      {review !== null ? <FixReview fix={review} repo="" open publishLabel="Add to website" onClose={() => setReview(null)} onChange={(fix) => { setReview(fix); if (fix.state === "merged" && selected !== null) setDrafts((rows) => rows.map((row) => row.draftId === selected ? { ...row, chip: "merged", fixId: fix.fixId } : row)); void refresh(); }} /> : null}
      </div>
    </div>
  );
}

function update(draftId: string, patch: Partial<Draft>) {
  return (rows: Draft[]) => rows.map((row) => row.draftId === draftId ? { ...row, ...patch } : row);
}

function failureLine(failure: string | null): string {
  if (failure === null || failure.length === 0 || failure === "The model request failed.") {
    return "The writing step did not finish. Nothing was saved. Try again.";
  }
  return failure;
}

function statusLabel(chip: string): string {
  if (chip === "researching" || chip === "drafting") return "Writing";
  if (chip === "ready") return "Ready to review";
  if (chip === "approved" || chip === "pull request open") return "Waiting to publish";
  if (chip === "merged") return "Complete";
  if (chip === "failed") return "Needs another try";
  return "In progress";
}

function toneOf(chip: string): "attention" | "improve" | "good" | "unknown" {
  if (chip === "failed") return "attention";
  if (chip === "merged" || chip === "approved") return "good";
  if (chip === "ready" || chip === "pull request open") return "improve";
  return "unknown";
}

function isPayload(value: unknown): value is Payload {
  return typeof value === "object" && value !== null;
}
