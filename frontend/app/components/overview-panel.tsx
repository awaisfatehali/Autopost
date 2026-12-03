"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

import { api, errorMessage } from "../lib/api";
import { useFeedback } from "./feedback";
import { Button } from "./ui/button";
import { StatusChip } from "./ui/status";

type Counts = { attention: number; improvements: number; pages: number };
type Run = {
  finishedAt: string | null;
  startedAt?: string | null;
  status?: string;
  counts: Counts;
  comparison: { baseline: boolean; previousFinishedAt: string | null; fixed: unknown[]; fresh: unknown[] };
  message: string;
};
type Past = { finishedAt: string | null; startedAt: string | null; status: string; counts: Counts };
type Finding = { ruleId: string; severity: string; paths: string[] };
type Rule = { id: string; title: string; severity: string; why: string; how: string };

const sampleFindings: Finding[] = [
  { ruleId: "title.missing", severity: "attention", paths: ["/contact"] },
  { ruleId: "image.alt-missing", severity: "attention", paths: ["/"] },
];

export function OverviewPanel({ allowSample = false }: { allowSample?: boolean }) {
  const feedback = useFeedback();
  const [run, setRun] = useState<Run | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [history, setHistory] = useState<Past[]>([]);
  const [site, setSite] = useState("your site");
  const [sample, setSample] = useState(false);
  const [phase, setPhase] = useState<"loading" | "error" | "empty" | "ready">("loading");
  const [error, setError] = useState("");
  const [crawlBusy, setCrawlBusy] = useState(false);
  const [busyRule, setBusyRule] = useState("");
  const [applied, setApplied] = useState<string[]>([]);

  const load = useCallback(() => {
    setPhase("loading");
    setError("");
    void api("/api/profile", "GET").then((result) => {
      const host = siteHost(result.data);
      if (host !== null) setSite(host);
    });
    void api("/api/crawls", "GET").then((result) => {
      if (isRecord(result.data) && Array.isArray(result.data.runs)) {
        setHistory(result.data.runs.filter(isPast));
      }
    });
    void api("/api/crawls/current", "GET").then((result) => {
      if (!result.ok || !isRecord(result.data)) {
        setPhase("error");
        setError(errorMessage(result.data, "The overview could not be loaded."));
        return;
      }
      const next = isRun(result.data.run) ? result.data.run : null;
      setRun(next);
      setFindings(Array.isArray(result.data.findings) ? result.data.findings.filter(isFinding) : []);
      setRules(Array.isArray(result.data.rules) ? result.data.rules.filter(isRule) : []);
      setPhase(next === null ? "empty" : "ready");
    });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function runCrawl() {
    setCrawlBusy(true);
    void api("/api/crawls", "POST", {}, {
      progress: "Starting the crawl.",
      success: { title: "Crawl started", message: "Crawl started. Results appear on this page when it finishes, usually within a few minutes.", next: "You can leave this page and come back." },
    }).then((result) => {
      setCrawlBusy(false);
      if (result.ok) load();
    });
  }

  async function applyFix(ruleId: string) {
    setBusyRule(ruleId);
    const drafted = await api("/api/fixes/draft", "POST", { ruleId }, { progress: "Drafting the fix from the crawl." });
    if (!drafted.ok || !isRecord(drafted.data) || !isFix(drafted.data.fix)) {
      setBusyRule("");
      return;
    }
    const approved = await api("/api/fixes/approve", "POST", { fixId: drafted.data.fix.fixId, hash: drafted.data.fix.contentHash }, { silent: true });
    if (!approved.ok) {
      setBusyRule("");
      feedback.error({ title: "The fix was not approved", message: errorMessage(approved.data, "The fix was not approved."), next: "Draft it again from Fixes." });
      return;
    }
    const opened = await api("/api/fixes/open", "POST", { fixId: drafted.data.fix.fixId }, { progress: "Opening the pull request." });
    if (!opened.ok || !isRecord(opened.data) || !isFix(opened.data.fix)) {
      setBusyRule("");
      return;
    }
    const merged = await api("/api/fixes/merge", "POST", { fixId: drafted.data.fix.fixId }, { progress: "Merging the pull request.", silent: true });
    setBusyRule("");
    const pullUrl = opened.data.fix.pullUrl;
    if (!merged.ok) {
      feedback.warning({ title: "The pull request is open", message: errorMessage(merged.data, "GitHub opened the pull request, but it was not merged."), next: "Use Merge on the Fixes page, or merge it on GitHub.", action: pullUrl ? { label: "View pull request", href: pullUrl } : undefined });
      return;
    }
    feedback.success({ title: "Pull request merged", message: "The pull request is merged. Your site updates after it redeploys.", next: "Run a crawl later to confirm the finding is gone.", action: pullUrl ? { label: "View pull request", href: pullUrl } : undefined });
    setApplied((current) => current.includes(ruleId) ? current : [...current, ruleId]);
  }

  const copy = new Map(rules.map((rule) => [rule.id, rule]));
  const shown = (sample ? sampleFindings : findings.filter((finding) => finding.severity === "attention")).slice(0, 5);
  const attention = sample ? 1 : run?.counts.attention ?? 0;
  const improvements = sample ? 0 : run?.counts.improvements ?? 0;
  const pages = sample ? 0 : run?.counts.pages ?? 0;
  const score = scoreOf(attention, improvements);
  const earlier = previousScore(history, run?.finishedAt ?? null);
  const delta = earlier === null ? null : score - earlier;
  const duration = durationOf(run, history);
  const points = history.filter((item) => item.status === "completed" && item.counts).map((item) => item.counts.attention).slice(-8);
  const showGrid = phase === "ready" || sample;

  return (
    <div className="dash">
      <header className="dash-head">
        <div>
          <p className="dash-kicker">Overview</p>
          <h1>{site}</h1>
          <p className="dash-meta">{run?.finishedAt ? `Last crawl ${relativeTime(run.finishedAt)}` : "No finished crawl yet"}</p>
        </div>
        <Button type="button" loading={crawlBusy} onClick={runCrawl}>{crawlBusy ? "Starting the crawl" : "Run crawl"}</Button>
      </header>
      {phase === "loading" && !sample ? <DashSkeleton /> : null}
      {phase === "error" && !sample ? <DashMessage tone="error" message={error} action={<Button type="button" variant="secondary" onClick={load}>Try again</Button>} /> : null}
      {phase === "empty" && !sample ? (
        <DashMessage
          tone="empty"
          message="Start a crawl after the client profile is saved. This card fills in from that result."
          action={<Button type="button" loading={crawlBusy} onClick={runCrawl}>Run crawl</Button>}
        />
      ) : null}
      {showGrid ? (
        <section className="dash-grid">
          <article className="dash-card span-4">
            <p className="dash-label">Site health</p>
            <div className="dash-gauge-row">
              <Gauge score={score} />
              <div>
                <p className="dash-score">{score}</p>
                <p className="dash-delta">{deltaLabel(delta)}</p>
              </div>
            </div>
            <p className="dash-note">{sample ? "Sample data is showing. It is not a crawl of the client site." : "Score is 100 minus 12 for each critical issue and 3 for each improvement."}</p>
          </article>
          <article className="dash-card span-4">
            <p className="dash-label">Issues by severity</p>
            <SeverityBar attention={attention} improvements={improvements} />
            <ul className="dash-legend">
              <li><i className="dot is-attention" /> Critical <strong>{attention}</strong></li>
              <li><i className="dot is-improve" /> Improvements <strong>{improvements}</strong></li>
            </ul>
          </article>
          <article className="dash-card span-4">
            <p className="dash-label">Last crawl</p>
            <p className="dash-score">{pages}</p>
            <p className="dash-note">Pages scanned</p>
            <p className="dash-note">Duration {duration}</p>
            <StatusChip tone={run?.status === "failed" ? "attention" : run?.finishedAt ? "good" : "unknown"}>{run?.status === "running" || run?.status === "queued" ? "In progress" : run?.finishedAt ? "Finished" : "No crawl"}</StatusChip>
            {points.length === 0 ? <p className="dash-note">No earlier runs to chart.</p> : <Sparkline points={points} />}
          </article>
          <article className="dash-card span-8">
            <p className="dash-label">Urgent findings</p>
            {shown.length === 0 ? <p className="dash-note">Nothing urgent is waiting.</p> : (
              <ul className="dash-findings">
                {shown.map((finding) => {
                  const rule = copy.get(finding.ruleId);
                  const path = finding.paths[0] ?? "/";
                  const done = applied.includes(finding.ruleId);
                  return (
                    <li key={`${finding.ruleId}-${path}`}>
                      <i className="dot is-attention" aria-hidden="true" />
                      <div>
                        <p className="dash-issue">{rule?.title ?? finding.ruleId}</p>
                        <p className="dash-url" title={path}>{path}</p>
                      </div>
                      {done ? <StatusChip tone="good">Applied</StatusChip> : (
                        <Button type="button" size="sm" variant="secondary" loading={busyRule === finding.ruleId} onClick={() => void applyFix(finding.ruleId)}>
                          {busyRule === finding.ruleId ? "Applying this fix" : "Apply fix"}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
          <article className="dash-card span-4">
            <p className="dash-label">Recent activity</p>
            <Activity run={sample ? null : run} history={sample ? [] : history} />
          </article>
        </section>
      ) : null}
      {allowSample ? <Button variant="secondary" onClick={() => setSample((value) => !value)}>{sample ? "Show the latest crawl" : "Load sample data"}</Button> : null}
    </div>
  );
}

const cardSlots = [
  { label: "Site health", span: "span-4", shape: "gauge" },
  { label: "Issues by severity", span: "span-4", shape: "bar" },
  { label: "Last crawl", span: "span-4", shape: "spark" },
  { label: "Urgent findings", span: "span-8", shape: "rows" },
  { label: "Recent activity", span: "span-4", shape: "time" },
] as const;

function DashSkeleton() {
  return (
    <div className="dash-grid" aria-busy="true" aria-label="Loading overview">
      {cardSlots.map((slot) => (
        <div key={slot.label} className={`dash-card dash-skel ${slot.span}`} data-shape={slot.shape}>
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

function DashMessage({ tone, message, action }: { tone: "empty" | "error"; message: string; action: ReactNode }) {
  return (
    <section className="dash-grid">
      {cardSlots.map((slot) => (
        <article key={slot.label} className={`dash-card ${slot.span} dash-${tone}`} role={tone === "error" ? "alert" : undefined}>
          <p className="dash-label">{slot.label}</p>
          <p>{message}</p>
          {action}
        </article>
      ))}
    </section>
  );
}

function Gauge({ score }: { score: number }) {
  const radius = 62;
  const circ = 2 * Math.PI * radius;
  const dash = (score / 100) * circ;
  return (
    <svg className="dash-gauge" viewBox="0 0 160 160" role="img" aria-label={`Health score ${score}`}>
      <circle cx="80" cy="80" r={radius} fill="none" stroke="var(--border)" strokeWidth="12" />
      <circle cx="80" cy="80" r={radius} fill="none" stroke="var(--primary)" strokeWidth="12" strokeDasharray={`${dash} ${circ - dash}`} strokeLinecap="round" transform="rotate(-90 80 80)" />
    </svg>
  );
}

function SeverityBar({ attention, improvements }: { attention: number; improvements: number }) {
  const total = Math.max(attention + improvements, 1);
  return (
    <div className="dash-bar" role="img" aria-label={`${attention} critical, ${improvements} improvements`}>
      <span style={{ width: `${(attention / total) * 100}%` }} />
      <span style={{ width: `${(improvements / total) * 100}%` }} />
    </div>
  );
}

function Sparkline({ points }: { points: number[] }) {
  const width = 220;
  const height = 48;
  const max = Math.max(...points, 1);
  const step = points.length <= 1 ? width : width / (points.length - 1);
  const line = points.map((point, index) => `${index * step},${height - (point / max) * (height - 8) - 4}`).join(" ");
  return (
    <svg className="dash-spark" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Critical issues across recent crawls">
      <polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={line} />
    </svg>
  );
}

function Activity({ run, history }: { run: Run | null; history: Past[] }) {
  if (run === null) return <p className="dash-note">Activity appears after a finished crawl.</p>;
  const events = [
    run.finishedAt ? `Crawl finished ${relativeTime(run.finishedAt)}` : "A crawl is in progress",
    `${run.comparison.fixed.length} fixed since the previous crawl`,
    `${run.comparison.fresh.length} new since the previous crawl`,
    ...history.filter((item) => item.finishedAt && item.finishedAt !== run.finishedAt).slice(0, 3).map((item) => `Earlier crawl ${relativeTime(item.finishedAt ?? "")}`),
  ];
  return (
    <ol className="dash-timeline">
      {events.map((event) => <li key={event}>{event}</li>)}
    </ol>
  );
}

function scoreOf(attention: number, improvements: number): number {
  return Math.max(0, Math.min(100, 100 - attention * 12 - improvements * 3));
}

function previousScore(history: Past[], currentFinished: string | null): number | null {
  const earlier = history.filter((item) => item.status === "completed" && item.finishedAt !== currentFinished && item.finishedAt !== null);
  earlier.sort((left, right) => (right.finishedAt ?? "").localeCompare(left.finishedAt ?? ""));
  const previous = earlier[0];
  if (!previous) return null;
  return scoreOf(previous.counts.attention, previous.counts.improvements);
}

function durationOf(run: Run | null, history: Past[]): string {
  const match = history.find((item) => item.finishedAt !== null && item.finishedAt === run?.finishedAt) ?? null;
  const started = run?.startedAt ?? match?.startedAt ?? null;
  const finished = run?.finishedAt ?? match?.finishedAt ?? null;
  if (started === null || finished === null) return "not recorded";
  const minutes = Math.max(0, Math.round((new Date(finished).getTime() - new Date(started).getTime()) / 60000));
  return minutes < 1 ? "under a minute" : `${minutes} min`;
}

function deltaLabel(delta: number | null): string {
  if (delta === null) return "No earlier crawl to compare";
  if (delta === 0) return "Same score as the previous crawl";
  return delta > 0 ? `Up ${delta} from the previous crawl` : `Down ${Math.abs(delta)} from the previous crawl`;
}

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const minutes = Math.round((Date.now() - then) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function siteHost(data: unknown): string | null {
  if (!isRecord(data) || !isRecord(data.profile) || typeof data.profile.siteUrl !== "string") return null;
  try {
    return new URL(data.profile.siteUrl).host;
  } catch {
    return data.profile.siteUrl;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCounts(value: unknown): value is Counts {
  return isRecord(value) && typeof value.attention === "number" && typeof value.improvements === "number" && typeof value.pages === "number";
}

function isRun(value: unknown): value is Run {
  return isRecord(value) && isCounts(value.counts) && isRecord(value.comparison);
}

function isPast(value: unknown): value is Past {
  return isRecord(value) && isCounts(value.counts) && typeof value.status === "string";
}

function isFinding(value: unknown): value is Finding {
  return isRecord(value) && typeof value.ruleId === "string" && typeof value.severity === "string";
}

function isRule(value: unknown): value is Rule {
  return isRecord(value) && typeof value.id === "string" && typeof value.title === "string";
}

function isFix(value: unknown): value is { fixId: string; contentHash: string; pullUrl?: string } {
  return isRecord(value) && typeof value.fixId === "string" && typeof value.contentHash === "string";
}
