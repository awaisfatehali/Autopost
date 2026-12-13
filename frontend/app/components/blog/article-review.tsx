"use client";

import { useState } from "react";

import { Button } from "../ui/button";
import { Dialog } from "../ui/overlay";

type Source = { url: string; fetchedAt: string; quote: string };
type Claim = { text: string; kind: string; confirmed: boolean };
type Check = { id: string; ok: boolean; blocking: boolean; message: string };

export type ReviewDraft = {
  draftId: string;
  topic: string;
  pageType: string;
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
};

export function ArticleReview({
  draft,
  busy,
  posted = false,
  onPatch,
  onSave,
  onRegenerate,
  onPublish,
}: {
  draft: ReviewDraft;
  busy: boolean;
  posted?: boolean;
  onPatch: (patch: Partial<ReviewDraft>) => void;
  onSave: (patch: Record<string, unknown>) => void;
  onRegenerate: () => void;
  onPublish: () => void;
}) {
  const [sourcesOpen, setSourcesOpen] = useState(false);
  return (
    <div id="written-draft" className="studio">
      <form className="stack" onSubmit={(event) => event.preventDefault()}>
        <label className="field">Title
          <input value={draft.title} maxLength={60} onChange={(event) => onPatch({ title: event.target.value })} onBlur={() => onSave({ title: draft.title })} />
        </label>
        <label className="field">Description
          <textarea value={draft.description} maxLength={160} onChange={(event) => onPatch({ description: event.target.value })} onBlur={() => onSave({ description: draft.description })} />
        </label>
        <label className="field">Slug
          <input value={draft.slug} onChange={(event) => onPatch({ slug: event.target.value })} onBlur={() => onSave({ slug: draft.slug })} />
        </label>
        <label className="field">Body
          <textarea value={draft.bodyHtml} rows={10} onChange={(event) => onPatch({ bodyHtml: event.target.value })} onBlur={() => onSave({ bodyHtml: draft.bodyHtml })} />
        </label>
        {posted || draft.scheduled === true ? null : <label className="field"><input type="checkbox" checked={draft.reviewed} onChange={(event) => { onPatch({ reviewed: event.target.checked }); onSave({ reviewed: event.target.checked }); }} /> I reviewed this content and the facts are correct</label>}
        {draft.scheduled === true && !posted ? <p className="quiet">This scheduled article publishes on its own.</p> : null}
        <div className="row studio-toolbar">
          {posted ? <p className="m-0 font-semibold">Added to website</p> : (
            <>
              <Button disabled={busy} onClick={onRegenerate}>{busy ? "Working" : "Regenerate"}</Button>
              <Button disabled={busy} onClick={onPublish}>{busy ? "Preparing the draft" : draft.scheduled === true ? "Publish" : "Review changes"}</Button>
              <Button type="button" variant="secondary" onClick={() => setSourcesOpen(true)}>View source</Button>
            </>
          )}
        </div>
      </form>
      <aside className="studio-preview-pane">
        <iframe className="studio-preview" title="Draft preview" sandbox="" srcDoc={preview(draft)} />
      </aside>
      <Dialog open={sourcesOpen} title="Sources" className="source-dialog" onClose={() => setSourcesOpen(false)}>
        {(draft.questions ?? []).length > 0 ? <p>Questions people ask: {(draft.questions ?? []).join(" ")}</p> : null}
        {draft.sources.length === 0 ? <p>No sources yet.</p> : (
          <ul className="source-list">
            {draft.sources.map((source) => (
              <li key={source.url}><a href={source.url}>{source.url}</a><p>{new Date(source.fetchedAt).toLocaleDateString()} {source.quote}</p></li>
            ))}
          </ul>
        )}
        <div className="row"><Button type="button" variant="secondary" onClick={() => setSourcesOpen(false)}>Close</Button></div>
      </Dialog>
      <aside className="studio-side">
        <section className="panel">
          <h2>Checks</h2>
          <ul className="check-list">
            {draft.checks.map((check) => <li key={check.id}>{check.ok ? "Ready" : "Needs a change"}: {check.message}</li>)}
          </ul>
          {draft.similarity !== null ? <p>Similarity {draft.similarity.score}: {draft.similarity.message}</p> : null}
          {draft.linkWarning !== null ? <p>{draft.linkWarning}</p> : null}
        </section>
        <section className="panel">
          <h2>Claims</h2>
          {draft.claims.length === 0 ? <p>No numbers, dates, prices, or names need a source.</p> : (
            <ul className="claim-list">
              {draft.claims.map((claim) => (
                <li key={claim.text}>
                  {claim.confirmed ? claim.text : `Needs a source or removal: ${claim.text}`}
                  {claim.confirmed ? null : <Button variant="secondary" onClick={() => onSave({ confirm: claim.text })}>Confirm</Button>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

function preview(draft: ReviewDraft): string {
  const body = draft.bodyHtml.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeText(draft.title)}</title><style>body{margin:0;padding:32px;background:#fbf8f3;color:#1c1915;font:16px/1.6 "Segoe UI",sans-serif}h1{font-size:28px;line-height:1.3;margin:0 0 16px}a{color:#1e3f34}</style></head><body><article><h1>${escapeText(draft.h1 || draft.title)}</h1>${body}</article></body></html>`;
}

function escapeText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
