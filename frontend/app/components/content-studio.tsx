"use client";

import { useEffect, useState } from "react";

import { api, errorMessage } from "../lib/api";
import { Button } from "./ui/button";
import { ErrorState, SkeletonBlock } from "./ui/states";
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
  failure: string | null;
  fixId: string | null;
};
type Payload = { drafts?: Draft[]; services?: string[]; areas?: string[]; topics?: string[]; draft?: Draft; fixId?: string; fix?: FixView };

export function ContentStudio({ kind }: { kind: "blog" | "page" }) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [topics, setTopics] = useState<string[]>([]);
  const [topic, setTopic] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<FixView | null>(null);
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
    if (!drafts.some((draft) => draft.chip === "researching" || draft.chip === "drafting")) {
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

  async function suggest() {
    setBusy(true);
    const result = await api("/api/blog/topics", "POST", {}, { progress: "Looking for topics from the client profile.", success: { title: "Topic suggestions are ready", message: "Topics are ready to review.", next: "Choose one to start a draft." } });
    setBusy(false);
    if (!result.ok || !isPayload(result.data)) {
      return;
    }
    setTopics(result.data.topics ?? []);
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
      <div className="stack" aria-busy="true">
        <h1>{kind === "blog" ? "Blog" : "New pages"}</h1>
        <SkeletonBlock />
        <SkeletonBlock />
      </div>
    );
  }

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>{kind === "blog" ? "Blog" : "New pages"}</h1>
          <p className="quiet">{kind === "blog" ? "Write a short article, check the facts, then send it to the site." : "Add a page visitors can find. You review it before it goes live."}</p>
        </div>
      </header>
      {failed.length > 0 ? <ErrorState title="The drafts could not be loaded" onRetry={() => void refresh()}>{failed}</ErrorState> : null}
      {kind === "page" ? (
        <NewPagesForm drafts={drafts} busy={busy} onWrite={(topic, type) => void write(topic, type)} onOpen={setSelected} />
      ) : (
        <section className="panel stack compact-form">
          <h2>Start an article</h2>
          <p className="quiet">Ask for ideas, or type your own topic.</p>
          <Button disabled={busy} onClick={() => void suggest()}>{busy ? "Working" : "Suggest 5 topics"}</Button>
          {topics.length > 0 ? (
            <div className="ledger-wrap">
              <table className="ledger data-table">
                <thead><tr><th scope="col">Topic</th><th scope="col">Action</th></tr></thead>
                <tbody>
                  {topics.map((item) => (
                    <tr key={item}>
                      <th scope="row">{item}</th>
                      <td><Button variant="secondary" disabled={busy} onClick={() => void write(item)}>Write this</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <form className="topic-row" onSubmit={(event) => { event.preventDefault(); if (topic.trim().length > 1) void write(topic.trim()); }}>
            <label className="field" style={{ flex: 1 }}>Your topic
              <input value={topic} onChange={(event) => setTopic(event.target.value)} />
            </label>
            <Button type="submit" disabled={busy || topic.trim().length < 2}>Write this</Button>
          </form>
        </section>
      )}
      <section className="stack">
        <h2>{kind === "blog" ? "Your articles" : "Pages in progress"}</h2>
        {failed.length === 0 && drafts.length === 0 ? <p>{kind === "blog" ? "No articles yet. Suggest a topic or type one above." : "No pages in progress. Choose a page above to start one."}</p> : null}
        {drafts.length > 0 ? (
          <div className="ledger-wrap">
            <table className="ledger data-table">
              <thead><tr><th scope="col">{kind === "blog" ? "Article" : "Page"}</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
              <tbody>
                {drafts.map((draft) => (
                  <tr key={draft.draftId}>
                    <th scope="row">{draft.topic}</th>
                    <td>
                      <StatusChip tone={toneOf(draft.chip)}>{statusLabel(draft.chip)}</StatusChip>
                      {draft.chip === "failed" ? <p className="quiet">{failureLine(draft.failure)}</p> : null}
                    </td>
                    <td><Button variant="secondary" onClick={() => setSelected(draft.draftId)}>Open</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
      {current !== null && current.chip === "failed" ? (
        <section className="panel stack">
          <h2>This page was not written</h2>
          <p>{failureLine(current.failure)}</p>
          <Button disabled={busy} onClick={() => void write(current.topic, current.pageType)}>Try again</Button>
        </section>
      ) : null}
      {current !== null && current.chip !== "researching" && current.chip !== "drafting" && current.chip !== "failed" ? (
        <div className="studio">
          <form className="stack" onSubmit={(event) => event.preventDefault()}>
            <label className="field">Title
              <input value={current.title} maxLength={60} onChange={(event) => setDrafts(update(current.draftId, { title: event.target.value }))} onBlur={() => void save({ title: current.title })} />
            </label>
            <label className="field">Description
              <textarea value={current.description} maxLength={160} onChange={(event) => setDrafts(update(current.draftId, { description: event.target.value }))} onBlur={() => void save({ description: current.description })} />
            </label>
            <label className="field">Slug
              <input value={current.slug} onChange={(event) => setDrafts(update(current.draftId, { slug: event.target.value }))} onBlur={() => void save({ slug: current.slug })} />
            </label>
            <label className="field">Body
              <textarea value={current.bodyHtml} rows={10} onChange={(event) => setDrafts(update(current.draftId, { bodyHtml: event.target.value }))} onBlur={() => void save({ bodyHtml: current.bodyHtml })} />
            </label>
            <iframe className="studio-preview" title="Draft preview" sandbox="" srcDoc={preview(current)} />
            <label className="field"><input type="checkbox" checked={current.reviewed} onChange={(event) => { setDrafts(update(current.draftId, { reviewed: event.target.checked })); void save({ reviewed: event.target.checked }); }} /> I reviewed this content and the facts are correct</label>
            <Button disabled={busy} onClick={() => void publish()}>Review changes</Button>
          </form>
          <aside className="studio-side">
            <section className="panel">
              <h2>Sources</h2>
              {(current.questions ?? []).length > 0 ? <p>Questions people ask: {(current.questions ?? []).join(" ")}</p> : null}
              {current.sources.length === 0 ? <p>No sources yet.</p> : (
                <ul className="source-list">
                  {current.sources.map((source) => (
                    <li key={source.url}><a href={source.url}>{source.url}</a><p>{new Date(source.fetchedAt).toLocaleDateString()} {source.quote}</p></li>
                  ))}
                </ul>
              )}
            </section>
            <section className="panel">
              <h2>Checks</h2>
              <ul className="check-list">
                {current.checks.map((check) => <li key={check.id}>{check.ok ? "Ready" : "Needs a change"}: {check.message}</li>)}
              </ul>
              {current.similarity !== null ? <p>Similarity {current.similarity.score}: {current.similarity.message}</p> : null}
              {current.linkWarning !== null ? <p>{current.linkWarning}</p> : null}
            </section>
            <section className="panel">
              <h2>Claims</h2>
              {current.claims.length === 0 ? <p>No numbers, dates, prices, or names need a source.</p> : (
                <ul className="claim-list">
                  {current.claims.map((claim) => (
                    <li key={claim.text}>
                      {claim.confirmed ? claim.text : `Needs a source or removal: ${claim.text}`}
                      {claim.confirmed ? null : <Button variant="secondary" onClick={() => void save({ confirm: claim.text })}>Confirm</Button>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
      ) : null}
      {current !== null && (current.chip === "researching" || current.chip === "drafting") ? <p role="status">This draft is still being written. The page updates when it is ready.</p> : null}
      {current?.failure && current.chip !== "failed" ? <ErrorState title="The draft failed">{current.failure}</ErrorState> : null}
      {notice.length > 0 ? <p role="status">{notice}</p> : null}
      {review !== null ? <FixReview fix={review} repo="" open onClose={() => setReview(null)} onChange={setReview} /> : null}
    </div>
  );
}

function update(draftId: string, patch: Partial<Draft>) {
  return (rows: Draft[]) => rows.map((row) => row.draftId === draftId ? { ...row, ...patch } : row);
}

function preview(draft: Draft): string {
  const body = draft.bodyHtml.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeText(draft.title)}</title></head><body><h1>${escapeText(draft.h1 || draft.title)}</h1>${body}</body></html>`;
}

function escapeText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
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
