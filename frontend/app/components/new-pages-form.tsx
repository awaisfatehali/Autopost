"use client";

import { useEffect, useState } from "react";

import { api, errorMessage } from "../lib/api";
import { Button, ButtonLink } from "./ui/button";
import { ErrorState, SkeletonBlock } from "./ui/states";

type PageKind = "service" | "location" | "faq" | "landing" | "about" | "other";
type Suggestion = { label: string; pageType: PageKind; reason: string; address: string };
type Existing = { title: string; href: string; leaf: string };
type Pattern = { base: string; folder: string; extension: "" | ".html" | ".htm"; trailingSlash: boolean };
type Ready = { state: "ready"; crawledAt: string; suggestions: Suggestion[]; other: Suggestion[]; pages: Existing[]; pattern: Pattern };
type Blocked = { state: "no_crawl" | "profile_incomplete"; message: string };
type DraftRef = { draftId: string; topic: string; chip: string };

const STOP = new Set(["and", "the", "for", "with", "our", "from"]);

export function NewPagesForm({
  drafts,
  busy,
  onWrite,
  onOpen,
}: {
  drafts: DraftRef[];
  busy: boolean;
  onWrite: (topic: string, pageType: string) => void;
  onOpen: (draftId: string) => void;
}) {
  const [payload, setPayload] = useState<Ready | Blocked | null>(null);
  const [failed, setFailed] = useState("");
  const [loading, setLoading] = useState(true);
  const [custom, setCustom] = useState("");
  const [pageType, setPageType] = useState<PageKind>("service");

  function load() {
    setLoading(true);
    void (async () => {
      const result = await api("/api/pages/suggestions", "GET", undefined, { silent: true });
      if (result.status !== 200 || !isPayload(result.data)) {
        setFailed(errorMessage(result.data, "The page suggestions could not be loaded."));
        setPayload(null);
        setLoading(false);
        return;
      }
      setPayload(result.data);
      setFailed("");
      setLoading(false);
    })();
  }

  useEffect(() => {
    let cancel = false;
    void (async () => {
      const result = await api("/api/pages/suggestions", "GET", undefined, { silent: true });
      if (cancel) return;
      if (result.status !== 200 || !isPayload(result.data)) {
        setFailed(errorMessage(result.data, "The page suggestions could not be loaded."));
        setPayload(null);
        setLoading(false);
        return;
      }
      setPayload(result.data);
      setFailed("");
      setLoading(false);
    })();
    return () => {
      cancel = true;
    };
  }, []);

  if (loading) return <SkeletonBlock label="Loading pages" />;
  if (failed.length > 0) {
    return <ErrorState title="The page suggestions could not be loaded" onRetry={load}>{failed}</ErrorState>;
  }
  if (payload === null || payload.state !== "ready") {
    if (payload === null) return null;
    const crawl = payload.state === "no_crawl";
    return (
      <div className="stack">
        <h2>{crawl ? "Run a crawl first" : "The client profile is incomplete"}</h2>
        <p>{payload.message}</p>
        <ButtonLink variant="primary" href={crawl ? "/crawl" : "/profile"}>{crawl ? "Run a crawl" : "Open Client profile"}</ButtonLink>
      </div>
    );
  }

  const ready = payload;
  const customName = custom.trim();
  const hit = customName.length > 0 ? existingPage(customName, ready.pages) : null;
  const close = hit === null && customName.length > 0 ? closeSuggestion(customName, [...ready.suggestions, ...ready.other]) : null;
  const address = customName.length > 0 ? publicAddress(ready.pattern, customName) : "";

  function writeTopic(topic: string, type: string) {
    const open = drafts.find((draft) => draft.chip !== "failed" && draft.chip !== "merged" && draft.topic.trim().toLowerCase() === topic.toLowerCase());
    if (open !== undefined) {
      onOpen(open.draftId);
      return;
    }
    const sent = type === "about" || type === "other" ? "landing" : type;
    onWrite(topic, sent);
  }

  const ideas = [...ready.suggestions, ...ready.other];

  return (
    <section className="panel stack compact-form">
      <h2>Pages you can add</h2>
      <p className="quiet">
        {ready.crawledAt.length > 0 ? <>Ideas from the crawl on {friendlyDate(ready.crawledAt)}. </> : <>Ideas from your latest crawl. </>}
        <a href="/crawl">Run a new crawl</a>
      </p>
      {ideas.length === 0 ? <p>The usual pages are already on the site. Add a custom page below.</p> : (
        <div className="ledger-wrap">
          <table className="ledger data-table labeled-table">
            <thead><tr><th scope="col">Page</th><th scope="col">Why it helps</th><th scope="col">Address</th><th scope="col">Action</th></tr></thead>
            <tbody>
              {ideas.map((item) => (
                <tr key={item.label}>
                  <th scope="row" data-label="Page">{item.label}</th>
                  <td data-label="Why it helps">{item.reason}</td>
                  <td className="break-path" data-label="Address">{item.address}</td>
                  <td data-label="Action"><Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => writeTopic(item.label, item.pageType)}>Write this page</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3>Or name your own page</h3>
      <label className="field" htmlFor="custom-page">Page name
        <input id="custom-page" value={custom} maxLength={80} autoComplete="off" aria-invalid={hit !== null || (customName.length > 0 && customName.length < 3)} onChange={(event) => setCustom(event.target.value)} />
      </label>
      {customName.length > 0 && customName.length < 3 ? <p className="field-error">Use 3 to 80 characters.</p> : null}
      {hit !== null ? <p className="field-error" role="alert">This page already exists. <a href={hit.href}>{hit.title.length > 0 ? hit.title : hit.href}</a></p> : null}
      {close !== null ? <p className="field-hint">This is close to {close}. Use that row if it is the same page.</p> : null}
      <label className="field" htmlFor="page-type">What kind of page is it?
        <select id="page-type" value={pageType} onChange={(event) => setPageType(event.target.value as PageKind)}>
          <option value="service">Service</option>
          <option value="location">Location</option>
          <option value="faq">Questions and answers</option>
          <option value="landing">General page</option>
          <option value="about">About</option>
          <option value="other">Other</option>
        </select>
      </label>
      <p className="quiet">It will live at <span className="break-path">{address.length > 0 ? address : "a new address"}</span></p>
      <Button type="button" disabled={customName.length < 3 || hit !== null || busy} loading={busy} onClick={() => writeTopic(customName, pageType)}>Write this page</Button>
    </section>
  );
}

function friendlyDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "the latest crawl";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

function existingPage(name: string, pages: Existing[]): Existing | null {
  const slug = slugify(name);
  const titleKey = tokens(name).join(" ");
  return pages.find((page) => (slug.length > 0 && page.leaf === slug) || (titleKey.length > 0 && tokens(page.title).join(" ") === titleKey)) ?? null;
}

function closeSuggestion(name: string, suggestions: { label: string }[]): string | null {
  const mine = tokens(name);
  if (mine.length === 0) return null;
  for (const item of suggestions) {
    const theirs = tokens(item.label);
    if (theirs.length === 0) continue;
    const small = mine.length <= theirs.length ? mine : theirs;
    const large = new Set(mine.length <= theirs.length ? theirs : mine);
    if (small.every((word) => large.has(word))) return item.label;
  }
  return null;
}

function publicAddress(pattern: Pattern, label: string): string {
  const name = slugify(label);
  const safe = name.length > 0 ? name : "page";
  const leaf = pattern.extension.length > 0 ? `${safe}${pattern.extension}` : pattern.trailingSlash ? `${safe}/` : safe;
  const parts = [pattern.base.replace(/^\//, ""), pattern.folder, leaf].filter((part) => part.length > 0);
  return `/${parts.join("/")}`.replace(/\/{2,}/g, "/");
}

function slugify(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

function tokens(value: string): string[] {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter((word) => word.length > 0 && !STOP.has(word)).map(stem);
}

function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("es") && !word.endsWith("ss")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

function isPayload(value: unknown): value is Ready | Blocked {
  if (typeof value !== "object" || value === null || !("state" in value)) return false;
  const state = (value as { state?: unknown }).state;
  if (state === "no_crawl" || state === "profile_incomplete") return typeof (value as { message?: unknown }).message === "string";
  if (state !== "ready") return false;
  const ready = value as Partial<Ready>;
  return typeof ready.crawledAt === "string" && Array.isArray(ready.suggestions) && Array.isArray(ready.other) && Array.isArray(ready.pages) && typeof ready.pattern === "object";
}
