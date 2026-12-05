"use client";

import { ChevronDown, FileText, Gauge, Heading, Image, Info, Search, Share2, Type } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { api, errorMessage } from "../lib/api";
import { APP_NAME } from "../config";
import { buildCrawlReport, downloadHtml, type ReportIssue } from "../lib/crawl-report";
import {
  aliasNote,
  crawlPhase,
  fixableFindings,
  friendlyWhen,
  historyStatus,
  historyWhen,
  improvementDelta,
  plural,
  queuedIsStale,
  relativeSitePath,
  scanChip,
  sinceLabel,
  summaryLine,
  type FoldedPage,
} from "../lib/crawl-display";
import { fixAction, fixKind } from "../lib/fixable";
import { IssueCard } from "./crawl/issue-card";
import { useFeedback } from "./feedback";
import { FixReview, type FixView } from "./fix-review";
import { Button } from "./ui/button";
import { Menu } from "./ui/overlay";
import { LoadingSpinner } from "./ui/loading-spinner";
import { EmptyState, ErrorState } from "./ui/states";
import { StatusChip, StatusMark } from "./ui/status";

type Severity = "attention" | "improvement";
type Rule = { id: string; topic: string; severity: Severity; title: string; why: string; how: string };
type Finding = { ruleId: string; foldKey: string; paths: string[]; severity: Severity; evidence: string };
type PageRow = {
  path: string;
  requestedPath: string;
  finalUrl: string;
  foldKey: string;
  status: number | null;
  html: boolean;
  fileKind: "page" | "file";
  title: string | null;
  via: string;
  robots: string | null;
  canonical: string | null;
  loadTimeMs?: number | null;
};
type Run = {
  runId: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  message: string;
  stopReason: string | null;
  finishedAt: string | null;
  startedAt: string | null;
  counts: { addresses: number; pages: number; attention: number; improvements: number };
  comparison: {
    baseline: boolean;
    previousFinishedAt: string | null;
    fixed: { ruleId: string; foldKey: string }[];
    fresh: { ruleId: string; foldKey: string }[];
    unchanged: number;
    notRechecked: { ruleId: string; foldKey: string }[];
  };
  pagespeedSkipped: boolean;
  limits?: { pageCap?: number };
};

const TOPIC: Record<string, { label: string; icon: typeof Type }> = {
  titles: { label: "Titles and descriptions", icon: Type },
  headings: { label: "Headings and links", icon: Heading },
  social: { label: "Social sharing", icon: Share2 },
  structured: { label: "Richer search results", icon: FileText },
  images: { label: "Images", icon: Image },
  indexing: { label: "How pages are found", icon: Search },
  speed: { label: "Speed", icon: Gauge },
  files: { label: "Site files", icon: FileText },
};

export function CrawlPanel() {
  const feedback = useFeedback();
  const [loaded, setLoaded] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [active, setActive] = useState<Run | null>(null);
  const followCurrent = useRef(true);
  const told = useRef("");
  const [findings, setFindings] = useState<Finding[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [history, setHistory] = useState<Run[]>([]);
  const [filter, setFilter] = useState<"all" | Severity | "fixable">("all");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [scanMessage, setScanMessage] = useState("");
  const [scanReady, setScanReady] = useState(false);
  const [scanBusy, setScanBusy] = useState("");
  const [repo, setRepo] = useState("the repository");
  const [review, setReview] = useState<FixView | null>(null);
  const [zone, setZone] = useState("Asia/Karachi");
  const [now, setNow] = useState(() => new Date());
  const [seenAt, setSeenAt] = useState<Record<string, string>>({});
  const [older, setOlder] = useState(false);
  const [doneRules, setDoneRules] = useState<string[]>([]);

  function applyBody(data: Record<string, unknown>) {
    setError("");
    setRun(isRun(data.run) ? data.run : null);
    setFindings(Array.isArray(data.findings) ? data.findings.filter(isFinding) : []);
    setRules(Array.isArray(data.rules) ? data.rules.filter(isRule) : []);
  }

  function load(runId = "") {
    const follow = runId.length === 0;
    followCurrent.current = follow;
    const path = follow ? "/api/crawls/current" : `/api/crawls/current?runId=${encodeURIComponent(runId)}`;
    void api(path, "GET").then((result) => {
      setLoaded(true);
      if (!isRecord(result.data)) {
        setError("The crawl could not be loaded.");
        return;
      }
      const incoming = isRun(result.data.run) ? result.data.run : null;
      if (follow && incoming !== null && (incoming.status === "queued" || incoming.status === "running")) {
        setActive(incoming);
        return;
      }
      if (follow) setActive(null);
      applyBody(result.data);
    });
    void api("/api/crawls", "GET").then((result) => {
      setHistoryLoaded(true);
      if (isRecord(result.data) && Array.isArray(result.data.runs)) {
        setHistory(result.data.runs.filter(isRun));
      }
    });
  }

  useEffect(() => {
    load();
    void api("/api/scan", "GET").then((result) => {
      if (!isRecord(result.data)) return;
      setScanReady(result.data.ready === true);
      setScanMessage(typeof result.data.message === "string" ? result.data.message : "");
      setRepo(typeof result.data.repo === "string" && result.data.repo.length > 0 ? result.data.repo : "the repository");
    });
    void api("/api/fixes", "GET").then((result) => {
      if (!isRecord(result.data) || !Array.isArray(result.data.fixes)) return;
      const done = result.data.fixes.flatMap((fix) => {
        if (!isRecord(fix) || typeof fix.ruleId !== "string") return [];
        if (fix.state === "merged" || fix.confirmation === "fixed") return [fix.ruleId];
        return [];
      });
      setDoneRules(done);
    });
    void api("/api/settings", "GET").then((result) => {
      if (!isRecord(result.data)) return;
      const settings = isRecord(result.data.settings) ? result.data.settings : null;
      if (settings === null || !isRecord(settings.schedule)) return;
      const timezone = settings.schedule.timezone;
      if (typeof timezone === "string" && timezone.length > 0) setZone(timezone);
    });
  }, []);

  useEffect(() => {
    if (active === null) return;
    const timer = setInterval(() => {
      void api("/api/crawls/current", "GET").then((result) => {
        if (!isRecord(result.data)) return;
        const incoming = isRun(result.data.run) ? result.data.run : null;
        if (incoming !== null && (incoming.status === "queued" || incoming.status === "running")) {
          setActive(incoming);
          return;
        }
        setActive(null);
        if (followCurrent.current) applyBody(result.data);
      });
      void api("/api/crawls", "GET").then((result) => {
        if (isRecord(result.data) && Array.isArray(result.data.runs)) {
          setHistory(result.data.runs.filter(isRun));
        }
      });
    }, 2000);
    return () => clearInterval(timer);
  }, [active?.runId]);

  useEffect(() => {
    if (!historyLoaded || active === null || !followCurrent.current) return;
    const previous = history.find((item) => item.runId !== active.runId && item.status !== "queued" && item.status !== "running");
    if (previous === undefined) {
      if (run?.runId === active.runId) return;
      void api(`/api/crawls/current?runId=${encodeURIComponent(active.runId)}`, "GET").then((result) => {
        if (isRecord(result.data)) applyBody(result.data);
      });
      return;
    }
    if (run?.runId === previous.runId) return;
    void api(`/api/crawls/current?runId=${encodeURIComponent(previous.runId)}`, "GET").then((result) => {
      if (isRecord(result.data)) applyBody(result.data);
    });
  }, [historyLoaded, active, history, run?.runId]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const queued = active?.status === "queued" ? active : run?.status === "queued" ? run : null;
    if (queued === null || seenAt[queued.runId] !== undefined) return;
    const runId = queued.runId;
    const timer = window.setTimeout(() => {
      setSeenAt((current) => current[runId] !== undefined ? current : { ...current, [runId]: new Date().toISOString() });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [active, run, seenAt]);

  useEffect(() => {
    if (run === null || active !== null) return;
    const currentPhase = crawlPhase(run);
    const notable = currentPhase === "failed" || currentPhase === "cancelled" || currentPhase === "robots" || currentPhase === "limit" || currentPhase === "timeout";
    if (!notable) return;
    const key = `${run.runId}:${currentPhase}`;
    if (told.current === key) return;
    told.current = key;
    const notice = phaseCopy(currentPhase, run.message);
    feedback.warning(notice);
  }, [run, active, feedback]);

  const copy = useMemo(() => new Map(rules.map((rule) => [rule.id, rule])), [rules]);
  const running = active !== null;
  const showingPrevious = active !== null && run !== null && run.runId !== active.runId;
  const phase = crawlPhase(run);
  const visibleFindings = findings.filter((finding) => {
    if (filter === "all") return true;
    if (filter === "fixable") return fixKind(finding.ruleId) !== "manual";
    return finding.severity === filter;
  });
  const grouped = groupFindings(visibleFindings, copy);
  const attentionPages = new Set(findings.filter((finding) => finding.severity === "attention").map((finding) => finding.foldKey)).size;
  const fixable = fixableFindings(findings.map((finding) => finding.ruleId));
  const note = run === null ? null : aliasNote(run.counts.addresses, run.counts.pages);
  const when = run?.finishedAt ? friendlyWhen(run.finishedAt, now, zone) : null;
  const historyRows = older ? history : history.slice(0, 5);
  const newestId = history.reduce<{ id: string; time: number } | null>((best, item) => {
    const stamp = item.finishedAt ?? item.startedAt;
    const time = stamp === null ? 0 : new Date(stamp).getTime();
    if (best === null || time >= best.time) return { id: item.runId, time };
    return best;
  }, null)?.id ?? "";
  const completed = new Set([...doneRules, ...((run?.comparison.fixed ?? []).map((item) => item.ruleId))]);
  const issueRows = [...grouped.attention, ...grouped.topics.flatMap((topic) => topic.items)];
  const githubLabel = scanChip(scanReady, scanMessage);
  const githubTone = githubLabel.startsWith("GitHub") ? "good" : githubLabel === "Scan out of date" ? "attention" : "unknown";

  if (!loaded || !historyLoaded) {
    return (
      <div className="crawl" aria-busy="true">
        <LoadingSpinner label="Loading crawl" />
      </div>
    );
  }

  return (
    <div className="crawl">
      <header className="dash-head">
        <div>
          <h1>Crawl and audit</h1>
          {when ? <p className="dash-meta" title={when.exact}>Last crawl {when.label} ({when.ago})</p> : <p className="dash-meta">No crawl yet</p>}
          <StatusChip tone={active ? historyTone(active.status) : run ? historyTone(run.status) : "unknown"}>{active ? progressText(active) : run ? historyStatus(run.status) : "No crawl"}</StatusChip>
        </div>
        <div className="row crawl-actions">
          {running && active !== null ? (
            <div className="crawl-running">
              <div className="crawl-progress" role="progressbar" aria-valuetext={progressText(active)} />
              <Button variant="destructive" disabled={busy} onClick={() => cancel(active.runId)}>Cancel crawl</Button>
            </div>
          ) : (
            <Button disabled={busy} loading={busy} onClick={() => act("/api/crawls", {})}>{busy ? "Starting the crawl" : "Run crawl"}</Button>
          )}
          {run !== null ? (
            <Button variant="secondary" disabled={downloading} loading={downloading} onClick={() => void downloadReport()}>{downloading ? "Preparing the report" : "Download Report"}</Button>
          ) : null}
          <Button variant="secondary" disabled={scanBusy.length > 0} onClick={() => void runRepoScan()}>{scanBusy === "run" ? "Scanning the repository" : "Run repo scan"}</Button>
          <Button variant="secondary" disabled={scanBusy.length > 0} onClick={() => void confirmRepoScan()}>{scanBusy === "confirm" ? "Confirming the scan" : "Confirm scan"}</Button>
          {run !== null ? (
            <Menu label="Export" items={[
              { id: "findings", label: "Findings CSV", onSelect: () => { window.location.assign(exportHref(run.runId, "findings")); } },
              { id: "pages", label: "Pages CSV", onSelect: () => { window.location.assign(exportHref(run.runId, "pages")); } },
              { id: "json", label: "JSON", onSelect: () => { window.location.assign(exportHref(run.runId, "json")); } },
            ]} />
          ) : null}
          <a href="/fixes"><StatusChip tone={githubTone}>{githubLabel}</StatusChip></a>
        </div>
      </header>
      {error.length > 0 ? <ErrorState title="The crawl could not be loaded" onRetry={() => load()}>{error}</ErrorState> : null}
      {phase === "empty" && active === null ? (
        <EmptyState title="No crawl yet" action={<Button disabled={busy} onClick={() => act("/api/crawls", {})}>Run crawl</Button>}>
          A crawl reads the public pages of your site and lists what to improve.
        </EmptyState>
      ) : null}
      {active !== null && run === null ? <LoadingSpinner label="Loading crawl" /> : null}
      {run !== null && phase !== "empty" ? (
        <div className={showingPrevious ? "is-dim stack" : "stack"}>
          {running ? <p className="quiet" role="status">{showingPrevious ? "A crawl is in progress. These results are from the previous crawl." : "A crawl is in progress. Results update as pages are checked."}</p> : null}
          <PhaseNote phase={phase} message={run.message} />
          <section className="sheet audit-sheet stack">
            <div className="row">
              <StatusMark tone={attentionPages === 0 ? "good" : "attention"} hideLabel />
              <h2>{attentionPages === 0 ? "No urgent problems found" : attentionPages === 1 ? "1 page needs attention" : `${attentionPages} pages need attention`}</h2>
            </div>
            <p className="prose">{summaryLine({ pages: run.counts.pages, improvements: run.counts.improvements, attention: run.counts.attention, fixable, scanReady })}</p>
            {scanReady ? null : (
              <div className="notice">
                <p>{scanMessage.length > 0 ? scanMessage : "GitHub is connected. Use Run repo scan, then Confirm scan, before Fix it."}</p>
              </div>
            )}
            <ul className="stat-strip">
              <li><span>Pages scanned</span><strong>{run.counts.pages}</strong></li>
              <li><span>Issues found</span><strong>{run.counts.attention + run.counts.improvements}</strong></li>
              <li><span>Critical</span><strong>{run.counts.attention}</strong></li>
              <li><span>Duration</span><strong>{crawlDuration(run)}</strong></li>
            </ul>
            {note !== null ? (
              <p className="quiet" title="An address is another URL that opens the same page.">
                <Info aria-hidden="true" size={16} /> {note}
              </p>
            ) : null}
            {phase === "first" ? <p>This is your first crawl, so there is nothing to compare yet.</p> : null}
            {phase === "ready" && run.comparison.previousFinishedAt !== null ? (
              <div className="stack">
                <p>Since your last crawl, {sinceLabel(run.comparison.previousFinishedAt, now, zone)}</p>
                <ul className="row tally-line">
                  <li><StatusChip tone="good">{`${plural(run.comparison.fixed.length, "fixed", "fixed")}`}</StatusChip></li>
                  <li><StatusChip tone="improve">{`${plural(run.comparison.fresh.length, "new", "new")}`}</StatusChip></li>
                  <li><StatusChip tone="unknown">{`${run.comparison.unchanged} unchanged`}</StatusChip></li>
                  <li title="This page was not crawled this time."><StatusChip tone="unknown">{`${plural(run.comparison.notRechecked.length, "page")} not rechecked`}</StatusChip></li>
                </ul>
              </div>
            ) : null}
            {run.pagespeedSkipped ? (
              <p className="quiet"><Info aria-hidden="true" size={16} /> Page speed data was not available, and JavaScript-only checks were skipped. The other checks still ran.</p>
            ) : null}
          </section>
          {issueRows.length >= 0 ? (
            <section className="stack">
              <div className="chip-scroll" role="group" aria-label="Filter findings">
                <FilterChip selected={filter === "all"} onClick={() => setFilter("all")}>{`All ${findings.length}`}</FilterChip>
                <FilterChip selected={filter === "attention"} onClick={() => setFilter("attention")}>{`Critical ${findings.filter((item) => item.severity === "attention").length}`}</FilterChip>
                <FilterChip selected={filter === "improvement"} onClick={() => setFilter("improvement")}>{`Improvements ${findings.filter((item) => item.severity === "improvement").length}`}</FilterChip>
                <FilterChip selected={filter === "fixable"} onClick={() => setFilter("fixable")}>{`Can fix in one click ${fixable}`}</FilterChip>
              </div>
              {issueRows.length === 0 ? <p>No findings in this crawl.</p> : (
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {issueRows.map((item) => {
                    const pageCount = new Set(item.findings.map((finding) => finding.foldKey)).size;
                    const done = completed.has(item.rule.id);
                    const critical = item.rule.severity === "attention";
                    return (
                      <li key={item.rule.id} className="min-w-0">
                        <IssueCard
                          title={item.rule.title}
                          severity={item.rule.severity}
                          why={item.rule.why}
                          how={item.rule.how}
                          pagesLabel={plural(pageCount, "page")}
                          status={done ? <StatusChip tone="good">Complete</StatusChip> : <StatusChip tone={critical ? "attention" : "improve"}>{critical ? "Needs attention" : "Open"}</StatusChip>}
                          action={done ? <span className="saved-mark">Fix applied</span> : <FixControl ruleId={item.rule.id} scanReady={scanReady} scanMessage={scanMessage} onReview={setReview} />}
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}
          {history.length >= 0 ? (
        <section className="stack">
          {history.length === 0 ? <p>No crawls yet.</p> : (
          <>
          <ol className="crawl-timeline">
            {historyRows.map((item) => {
              const previous = history[history.indexOf(item) + 1];
              const stamp = item.finishedAt ?? item.startedAt ?? seenAt[item.runId] ?? null;
              const stale = queuedIsStale(item.status, item.status === "queued" ? (seenAt[item.runId] ?? item.startedAt) : null, now);
              return (
                <li key={item.runId}>
                  <div>
                    <p>{item.status === "queued" || stamp === null ? "Waiting to start" : historyWhen(stamp, now, zone)} {newestId === item.runId ? <StatusChip tone="unknown" mark={false}>Latest</StatusChip> : null}</p>
                    <p className="dash-note">{improvementDelta(item.counts.improvements, previous ? previous.counts.improvements : null)}</p>
                  </div>
                  <StatusChip tone={historyTone(item.status)}>{item.status === "queued" ? "Waiting to start" : historyStatus(item.status)}</StatusChip>
                  {run?.runId === item.runId ? <StatusChip tone="good" mark={false}>Viewing</StatusChip> : <Button variant="secondary" size="sm" onClick={() => load(item.runId)}>View</Button>}
                  {stale ? (
                    <div className="stack">
                      <p>The crawl worker may not be running. Start it with npm run worker in the seo folder.</p>
                      <Button variant="secondary" onClick={() => cancel(item.runId)}>Remove</Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {history.length > 5 ? <Button variant="secondary" onClick={() => setOlder((value) => !value)}>{older ? "Show latest 5" : "Show older"}</Button> : null}
          </>
          )}
        </section>
          ) : null}
        </div>
      ) : null}
      {review !== null ? <FixReview fix={review} repo={repo} open onClose={() => setReview(null)} onChange={setReview} /> : null}
    </div>
  );

  async function runRepoScan() {
    setScanBusy("run");
    const result = await api("/api/scan", "POST", undefined, { progress: "Comparing crawled pages with the repository." });
    setScanBusy("");
    if (!result.ok || !isRecord(result.data)) return;
    const verified = typeof result.data.verified === "number" ? result.data.verified : 0;
    const total = typeof result.data.total === "number" ? result.data.total : 0;
    setScanReady(false);
    setScanMessage("Scan finished. Confirm it, then use Fix it.");
    feedback.success({ title: "Repo scan finished", message: `${verified} of ${total} pages match a file in the repository.`, next: "Confirm the scan, then use Fix it." });
  }

  async function confirmRepoScan() {
    setScanBusy("confirm");
    const result = await api("/api/scan/confirm", "POST", undefined, { success: { title: "Scan confirmed", message: "The repo scan is confirmed.", next: "Use Fix it to merge a change." } });
    setScanBusy("");
    if (!result.ok) return;
    setScanReady(true);
    setScanMessage("");
  }

  function cancel(runId: string) {
    void feedback.confirm({
      title: "Cancel this crawl?",
      message: "Pages already fetched stay saved. The rest will not be checked.",
      next: "Start a new crawl when you want a full result.",
      confirmLabel: "Cancel crawl",
      cancelLabel: "Keep crawling",
      destructive: true,
    }).then((yes) => {
      if (yes) act("/api/crawls/cancel", { runId });
    });
  }

  async function downloadReport() {
    if (run === null) return;
    setDownloading(true);
    const identity = await siteIdentity();
    const crawled = run.finishedAt === null ? now : new Date(run.finishedAt);
    const items = reportItems(findings, copy);
    const html = buildCrawlReport({
      appName: APP_NAME,
      businessName: identity.businessName,
      siteUrl: identity.siteUrl,
      crawledAt: run.finishedAt === null ? "Not finished" : friendlyWhen(run.finishedAt, now, zone).exact,
      generatedAt: friendlyWhen(now.toISOString(), now, zone).exact,
      headline: attentionPages === 0 ? "No urgent problems found" : attentionPages === 1 ? "1 page needs attention" : `${attentionPages} pages need attention`,
      summary: summaryLine({ pages: run.counts.pages, improvements: run.counts.improvements, attention: run.counts.attention, fixable, scanReady }),
      pages: run.counts.pages,
      issues: run.counts.attention + run.counts.improvements,
      critical: run.counts.attention,
      duration: crawlDuration(run),
      comparison: phase === "ready" && run.comparison.previousFinishedAt !== null
        ? `${sinceLabel(run.comparison.previousFinishedAt, now, zone).replace(/^since your crawl /, "Compared with your crawl ")}. ${plural(run.comparison.fixed.length, "fixed", "fixed")}, ${plural(run.comparison.fresh.length, "new", "new")}, ${run.comparison.unchanged} unchanged, ${plural(run.comparison.notRechecked.length, "page")} not rechecked.`
        : null,
      notes: [note, run.pagespeedSkipped ? "Page speed data was not available, and JavaScript-only checks were skipped. The other checks still ran." : null].filter((line): line is string => line !== null),
      items,
    });
    const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(crawled);
    downloadHtml(`autopost-ai-report-${stamp}.html`, html);
    setDownloading(false);
  }

  function act(path: string, body: unknown) {
    setBusy(true);
    const starting = path.endsWith("/crawls");
    void api(path, "POST", body, {
      progress: starting ? "Starting the crawl." : "Cancelling the crawl.",
      success: starting
        ? { title: "Crawl started", message: "Crawl started. Results appear on this page when it finishes, usually within a few minutes.", next: "You can leave this page and come back." }
        : { title: "Crawl cancelled", message: "The crawl was cancelled.", next: "Start a new crawl when you want fresh results." },
    }).then((result) => {
      setBusy(false);
      if (!result.ok) return;
      load();
    });
  }
}

function phaseCopy(phase: string, message: string): { title: string; message: string; next: string } {
  if (phase === "failed") return { title: "The crawl did not finish", message, next: "Start it again after checking the site URL." };
  if (phase === "cancelled") return { title: "Crawl cancelled", message: "This crawl was cancelled.", next: "Start a new crawl when you want a full result." };
  if (phase === "robots") return { title: "The crawl was blocked", message, next: "Update the crawl settings, then start again." };
  if (phase === "limit") return { title: "The crawl hit the page limit", message, next: "Raise the page limit in crawl settings, then start again." };
  if (phase === "timeout") return { title: "The crawl ran out of time", message, next: "Start the crawl again. A shorter site finishes sooner." };
  return { title: "Crawl update", message, next: "Start a new crawl when you want fresh results." };
}

function PhaseNote({ phase, message }: { phase: string; message: string }) {
  const copy = phaseCopy(phase, message);
  if (phase === "failed") return <ErrorState title={copy.title}>{`${copy.message} ${copy.next}`}</ErrorState>;
  if (phase === "cancelled" || phase === "robots" || phase === "limit" || phase === "timeout") {
    return <p className={phase === "cancelled" ? "notice" : "notice is-warning"} role="status">{copy.message} {copy.next}</p>;
  }
  return null;
}

function historyTone(status: string): "good" | "attention" | "improve" | "unknown" {
  if (status === "completed") return "good";
  if (status === "failed") return "attention";
  if (status === "running") return "improve";
  return "unknown";
}

function FilterChip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: string }) {
  return <button type="button" className={selected ? "chip-select is-selected" : "chip-select"} aria-pressed={selected} onClick={onClick}>{children}</button>;
}

function IssueGroups({ grouped, groupOpen, setOpenGroup, scanReady, scanMessage, onReview, base, pages, quickWins, showFirst }: {
  grouped: Grouped;
  groupOpen: string | null;
  setOpenGroup: (value: string | null | "unset") => void;
  scanReady: boolean;
  scanMessage: string;
  onReview: (fix: FixView) => void;
  base: string;
  pages: PageRow[];
  quickWins: { rule: Rule; findings: Finding[] }[];
  showFirst: boolean;
}) {
  return (
    <div className="stack">
      {showFirst ? <h3>Fix these first</h3> : null}
      {grouped.attention.map((item) => (
        <Issue key={item.rule.id} item={item} scanReady={scanReady} scanMessage={scanMessage} onReview={onReview} base={base} pages={pages} />
      ))}
      {quickWins.length > 0 ? (
        <div className="stack">
          <h3>Quick wins</h3>
          <ul className="stack">
            {quickWins.map((item) => (
              <li key={item.rule.id} className="row">
                <span>{item.rule.title}</span>
                <StatusChip tone="unknown" mark={false}>{plural(new Set(item.findings.map((finding) => finding.foldKey)).size, "page")}</StatusChip>
                <FixControl ruleId={item.rule.id} scanReady={scanReady} scanMessage={scanMessage} onReview={onReview} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {grouped.topics.map((topic) => {
        const meta = TOPIC[topic.topic] ?? { label: topic.topic, icon: FileText };
        const Icon = meta.icon;
        const pageCount = new Set(topic.items.flatMap((item) => item.findings.map((finding) => finding.foldKey))).size;
        const open = groupOpen === topic.topic;
        return (
          <section key={topic.topic} className="sheet">
            <button type="button" className="group-head" aria-expanded={open} onClick={() => setOpenGroup(open ? null : topic.topic)}>
              <Icon aria-hidden="true" size={16} />
              <span>{meta.label}</span>
              <span className="quiet">{`${plural(topic.items.length, "issue")}, ${plural(pageCount, "page")}`}</span>
              <span className="quiet group-preview">{topic.items.map((item) => item.rule.title).join(", ")}</span>
              <ChevronDown aria-hidden="true" size={16} />
            </button>
            {open ? topic.items.map((item) => (
              <Issue key={item.rule.id} item={item} scanReady={scanReady} scanMessage={scanMessage} onReview={onReview} base={base} pages={pages} />
            )) : null}
          </section>
        );
      })}
    </div>
  );
}

function Issue({ item, scanReady, scanMessage, onReview, base, pages, onlyPath }: {
  item: { rule: Rule; findings: Finding[] };
  scanReady: boolean;
  scanMessage: string;
  onReview: (fix: FixView) => void;
  base: string;
  pages: PageRow[];
  onlyPath?: string;
}) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const paths = [...new Set(item.findings.flatMap((finding) => finding.paths))].filter((path) => onlyPath === undefined || path === onlyPath);
  const shown = showAll ? paths : paths.slice(0, 5);
  const tone = item.rule.severity === "attention" ? "attention" : "improve";
  return (
    <article className="issue-row">
      <div className="row">
        <StatusMark tone={tone} />
        <h3>{item.rule.title}</h3>
        <StatusChip tone="unknown" mark={false}>{plural(new Set(item.findings.map((finding) => finding.foldKey)).size, "page")}</StatusChip>
        <FixControl ruleId={item.rule.id} scanReady={scanReady} scanMessage={scanMessage} onReview={onReview} />
        {onlyPath === undefined ? <button type="button" className="btn btn-quiet" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? "Hide pages" : `Which pages (${paths.length})`}</button> : null}
      </div>
      <p className="prose"><strong>What needs attention. </strong>{item.rule.why}</p>
      <p className="prose"><strong>How to fix it. </strong>{item.rule.how}</p>
      {open || onlyPath !== undefined ? (
        <div className="stack">
          <ul>
            {shown.map((path) => {
              const match = pages.find((page) => page.path === path || page.requestedPath === path);
              const relative = relativeSitePath(path, base);
              return (
                <li key={path}>
                  {relative}{" "}
                  {match?.finalUrl ? <a href={match.finalUrl}>Open</a> : null}{" "}
                  <button type="button" className="btn btn-quiet" onClick={() => void navigator.clipboard.writeText(relative)}>Copy</button>
                </li>
              );
            })}
          </ul>
          {paths.length > 5 ? <Button variant="quiet" onClick={() => setShowAll((value) => !value)}>{showAll ? "Show fewer" : `Show all ${paths.length} pages`}</Button> : null}
        </div>
      ) : null}
    </article>
  );
}

function FixControl({ ruleId, scanReady, scanMessage, onReview }: {
  ruleId: string;
  scanReady: boolean;
  scanMessage: string;
  onReview: (fix: FixView) => void;
}) {
  const [notice, setNotice] = useState("");
  const action = fixAction(ruleId, scanReady, scanMessage);
  if (action.kind === "manual") return <span>{action.label}</span>;
  if (action.kind === "blocked") return <a href="/fixes">{scanMessage.length > 0 ? scanMessage : "Run and confirm the repo scan first."}</a>;
  return (
    <>
      <Button variant="secondary" onClick={() => {
        void api("/api/fixes/draft", "POST", { ruleId }).then((result) => {
          if (result.status === 200 && isRecord(result.data) && isFixView(result.data.fix)) {
            onReview(result.data.fix);
            return;
          }
          setNotice(errorMessage(result.data, "The fix could not be drafted."));
        });
      }}>Fix it</Button>
      {notice.length > 0 ? <span role="status">{notice}</span> : null}
    </>
  );
}

function reportItems(findings: Finding[], copy: Map<string, Rule>): ReportIssue[] {
  const byRule = new Map<string, Finding[]>();
  for (const finding of findings) {
    const list = byRule.get(finding.ruleId) ?? [];
    list.push(finding);
    byRule.set(finding.ruleId, list);
  }
  const items: ReportIssue[] = [];
  for (const [id, rows] of byRule) {
    const rule = copy.get(id);
    if (rule === undefined) continue;
    const pages = [...new Set(rows.flatMap((row) => row.paths.length > 0 ? row.paths : [row.foldKey]))];
    const seen = [...new Set(rows.map((row) => row.evidence.trim()).filter((line) => line.length > 0 && line.toLowerCase() !== "none"))].slice(0, 3);
    items.push({
      title: rule.title,
      severity: rule.severity,
      topic: TOPIC[rule.topic]?.label ?? rule.topic,
      why: rule.why,
      how: rule.how,
      pages,
      seen,
    });
  }
  items.sort((left, right) => Number(right.severity === "attention") - Number(left.severity === "attention") || right.pages.length - left.pages.length);
  return items;
}

async function siteIdentity(): Promise<{ businessName: string; siteUrl: string }> {
  const result = await api("/api/profile", "GET", undefined, { silent: true });
  if (!isRecord(result.data) || !isRecord(result.data.profile)) return { businessName: "Your site", siteUrl: "" };
  const profile = result.data.profile;
  const siteUrl = typeof profile.siteUrl === "string" ? profile.siteUrl.trim() : "";
  const businessName = typeof profile.businessName === "string" ? profile.businessName.trim() : "";
  if (businessName.length > 0) return { businessName, siteUrl };
  try {
    return { businessName: new URL(siteUrl).host, siteUrl };
  } catch {
    return { businessName: "Your site", siteUrl };
  }
}

function crawlDuration(run: Run): string {
  if (run.startedAt === null || run.finishedAt === null) return "not recorded";
  const ms = new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "not recorded";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function PageBundles({ findings, pages, copy, scanReady, scanMessage, onReview, base, sourcePages }: {
  findings: Finding[];
  pages: FoldedPage[];
  copy: Map<string, Rule>;
  scanReady: boolean;
  scanMessage: string;
  onReview: (fix: FixView) => void;
  base: string;
  sourcePages: PageRow[];
}) {
  const bundles = pages.filter((page) => findings.some((finding) => finding.foldKey === page.foldKey || finding.paths.includes(page.path)));
  return (
    <div className="stack">
      {bundles.map((page) => (
        <section key={page.path} className="sheet stack">
          <h3>{page.title ?? page.displayPath}</h3>
          <p className="caption">{page.displayPath}</p>
          {findings.filter((finding) => finding.foldKey === page.foldKey || finding.paths.includes(page.path)).map((finding) => {
            const rule = copy.get(finding.ruleId);
            if (rule === undefined) return null;
            return <Issue key={finding.ruleId} item={{ rule, findings: [finding] }} scanReady={scanReady} scanMessage={scanMessage} onReview={onReview} base={base} pages={sourcePages} onlyPath={page.path} />;
          })}
        </section>
      ))}
    </div>
  );
}

type Grouped = ReturnType<typeof groupFindings>;

function groupFindings(findings: Finding[], copy: Map<string, Rule>) {
  const byRule = new Map<string, Finding[]>();
  for (const finding of findings) {
    const list = byRule.get(finding.ruleId) ?? [];
    list.push(finding);
    byRule.set(finding.ruleId, list);
  }
  const attention: { rule: Rule; findings: Finding[] }[] = [];
  const topics = new Map<string, { rule: Rule; findings: Finding[] }[]>();
  for (const [id, rows] of byRule) {
    const rule = copy.get(id);
    if (rule === undefined) continue;
    if (rule.severity === "attention") attention.push({ rule, findings: rows });
    else {
      const list = topics.get(rule.topic) ?? [];
      list.push({ rule, findings: rows });
      topics.set(rule.topic, list);
    }
  }
  attention.sort((left, right) => pagesOf(right) - pagesOf(left));
  const topicRows = [...topics.entries()].map(([topic, items]) => ({ topic, items })).sort((left, right) => {
    const leftPages = new Set(left.items.flatMap((item) => item.findings.map((finding) => finding.foldKey))).size;
    const rightPages = new Set(right.items.flatMap((item) => item.findings.map((finding) => finding.foldKey))).size;
    return rightPages - leftPages;
  });
  return { attention, topics: topicRows };
}

function pagesOf(item: { findings: Finding[] }): number {
  return new Set(item.findings.map((finding) => finding.foldKey)).size;
}

function progressText(run: Run): string {
  const cap = run.limits?.pageCap;
  if (typeof cap === "number" && cap > 0) return `${run.counts.pages} of ~${cap} pages checked`;
  return `${plural(run.counts.pages, "page")} checked`;
}

function exportHref(runId: string, kind: string): string {
  return `/api/crawls/export?runId=${encodeURIComponent(runId)}&kind=${kind}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRun(value: unknown): value is Run {
  return isRecord(value) && typeof value.runId === "string" && typeof value.status === "string" && isRecord(value.counts) && isRecord(value.comparison);
}

function isFinding(value: unknown): value is Finding {
  return isRecord(value) && typeof value.ruleId === "string" && typeof value.foldKey === "string" && typeof value.severity === "string" && Array.isArray(value.paths);
}

function isFixView(value: unknown): value is FixView {
  return isRecord(value) && typeof value.fixId === "string" && Array.isArray(value.files) && Array.isArray(value.pages);
}

function isRule(value: unknown): value is Rule {
  return isRecord(value) && typeof value.id === "string" && typeof value.title === "string" && typeof value.why === "string" && typeof value.how === "string" && typeof value.topic === "string";
}
