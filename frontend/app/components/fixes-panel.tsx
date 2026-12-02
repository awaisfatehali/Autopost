"use client";

import { useEffect, useState } from "react";

import { useFeedback } from "./feedback";
import { api, errorMessage } from "../lib/api";
import { shipAction } from "../lib/fixable";
import { type FixView } from "./fix-review";
import { Button } from "./ui/button";
import { TextField } from "./ui/fields";
import { Dialog } from "./ui/overlay";
import { StatusChip } from "./ui/status";
import { EmptyState, ErrorState } from "./ui/states";
import { Stepper } from "./ui/stepper";
import type { FixPhase } from "./ui/types";
import type { Tone } from "./ui/types";

type Severity = "attention" | "improvement";
type Filter = "all" | Severity;
type Issue = { ruleId: string; title: string; why: string; how: string; pages: string[]; severity: Severity };

export function FixesPanel() {
  const [fixes, setFixes] = useState<FixView[] | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [issuesReady, setIssuesReady] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [preview, setPreview] = useState<Issue | null>(null);
  const [step, setStep] = useState<FixPhase>("draft");
  const [running, setRunning] = useState(false);
  const [draftedFix, setDraftedFix] = useState<FixView | null>(null);
  const [scanReady, setScanReady] = useState(false);
  const [scanMessage, setScanMessage] = useState("Run and confirm the repo scan first.");
  const [scanBusy, setScanBusy] = useState("");
  const [selected, setSelected] = useState<FixView | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [conflict, setConflict] = useState("");
  const [busyRule, setBusyRule] = useState("");
  const feedback = useFeedback();

  function load() {
    void api("/api/fixes", "GET").then((result) => {
      if (!isRecord(result.data) || !Array.isArray(result.data.fixes)) {
        setError("");
        setFixes([]);
        return;
      }
      setError("");
      setFixes(result.data.fixes.filter(isFix));
    });
    void api("/api/crawls/current", "GET").then((result) => {
      if (!isRecord(result.data) || !Array.isArray(result.data.findings) || !Array.isArray(result.data.rules)) {
        setIssues([]);
        setIssuesReady(true);
        return;
      }
      setIssues(issuesFrom(result.data.findings, result.data.rules));
      setIssuesReady(true);
    });
    void api("/api/scan", "GET").then((result) => {
      if (!isRecord(result.data)) {
        return;
      }
      const ready = result.data.ready === true;
      setScanReady(ready);
      if (typeof result.data.message === "string" && result.data.message.length > 0) {
        setScanMessage(result.data.message);
      } else if (ready) {
        setScanMessage("");
      }
    });
  }

  useEffect(() => {
    load();
  }, []);

  async function openDetail(fix: FixView) {
    const result = await api("/api/fixes/refresh", "POST", { fixId: fix.fixId });
    if (result.status === 200 && isRecord(result.data) && isFix(result.data.fix)) {
      setSelected(result.data.fix);
      return;
    }
    setSelected(fix);
    setMessage(errorMessage(result.data, "The pull request state could not be refreshed."));
  }

  async function act(path: string, fix: FixView) {
    if (path.endsWith("/close")) {
      const yes = await feedback.confirm({ title: "Close this pull request?", message: "The pull request will close and the fix branch will be removed.", next: "You can draft the fix again later.", confirmLabel: "Close pull request", cancelLabel: "Keep it open", destructive: true });
      if (!yes) return;
    }
    if (path.endsWith("/undo")) {
      const yes = await feedback.confirm({ title: "Undo this fix?", message: "This opens a new pull request that puts the previous text back.", next: "Merge that pull request to publish the undo.", confirmLabel: "Open undo", cancelLabel: "Keep the fix", destructive: true });
      if (!yes) return;
    }
    const success = path.endsWith("/close")
      ? { title: "Pull request closed", message: "The pull request is closed.", next: "Draft the fix again if you still want the change." }
      : path.endsWith("/merge")
        ? { title: "Pull request merged", message: "The pull request is merged. Your site updates after it redeploys.", next: "Run a crawl later to confirm the finding is gone." }
        : { title: "Undo pull request opened", message: "An undo pull request is open.", next: "Merge it on GitHub or here to publish the previous text." };
    const progress = path.endsWith("/merge") ? "Merging the pull request." : path.endsWith("/undo") ? "Opening the undo pull request." : "Closing the pull request.";
    const result = await api(path, "POST", { fixId: fix.fixId }, { success, progress, silent: path.endsWith("/undo") });
    const diff = isRecord(result.data) && typeof result.data.diff === "string" ? result.data.diff : "";
    if (result.status === 409 && diff.length > 0) {
      setConflict(diff);
      feedback.warning({ title: "This can't be undone cleanly", message: "This fix can't be undone cleanly because the file changed after the merge.", next: "The original lines are shown below so you can change them by hand.", code: "fix_undo" });
      return;
    }
    if (!result.ok && path.endsWith("/undo")) {
      feedback.error({ title: "The undo did not open", message: errorMessage(result.data, "The undo did not open."), next: "Try again in a moment." });
      return;
    }
    if (!result.ok) {
      return;
    }
    setConflict("");
    setMessage("");
    load();
  }

  async function runRepoScan() {
    setScanBusy("run");
    setMessage("");
    const result = await api("/api/scan", "POST", undefined, { progress: "Comparing crawled pages with the repository." });
    setScanBusy("");
    if (!result.ok || !isRecord(result.data)) {
      return;
    }
    const verified = typeof result.data.verified === "number" ? result.data.verified : 0;
    const total = typeof result.data.total === "number" ? result.data.total : 0;
    setScanReady(false);
    setScanMessage("Scan finished. Confirm it, then accept a fix.");
    feedback.success({ title: "Repo scan finished", message: `${verified} of ${total} pages match a file in the repository.`, next: "Confirm the scan before opening a pull request." });
  }

  async function confirmRepoScan() {
    setScanBusy("confirm");
    setMessage("");
    const result = await api("/api/scan/confirm", "POST", undefined, { success: { title: "Scan confirmed", message: "The repo scan is confirmed.", next: "Accept a fix to open a pull request." } });
    setScanBusy("");
    if (!result.ok) {
      return;
    }
    setScanReady(true);
    setScanMessage("");
  }

  async function acceptAndOpen(ruleId: string) {
    setBusyRule(ruleId);
    setRunning(true);
    setStep("draft");
    setMessage("");
    const drafted = await api("/api/fixes/draft", "POST", { ruleId }, { progress: "Drafting the fix from the crawl." });
    if (!drafted.ok || !isRecord(drafted.data) || !isFix(drafted.data.fix) || typeof drafted.data.fix.contentHash !== "string") {
      setBusyRule("");
      setRunning(false);
      return;
    }
    setDraftedFix(drafted.data.fix);
    setStep("approved");
    const approved = await api("/api/fixes/approve", "POST", { fixId: drafted.data.fix.fixId, hash: drafted.data.fix.contentHash }, { silent: true });
    if (!approved.ok || !isRecord(approved.data) || !isFix(approved.data.fix)) {
      setBusyRule("");
      setRunning(false);
      feedback.error({ title: "The fix was not approved", message: errorMessage(approved.data, "The fix was not approved."), next: "Draft it again." });
      return;
    }
    setStep("pr");
    const opened = await api("/api/fixes/open", "POST", { fixId: drafted.data.fix.fixId }, { progress: "Opening the pull request." });
    if (!opened.ok || !isRecord(opened.data) || !isFix(opened.data.fix)) {
      setBusyRule("");
      setRunning(false);
      load();
      return;
    }
    setStep("merged");
    const merged = await api("/api/fixes/merge", "POST", { fixId: drafted.data.fix.fixId }, { progress: "Merging the pull request.", silent: true });
    setBusyRule("");
    setRunning(false);
    setPreview(null);
    const pullUrl = typeof opened.data.fix.pullUrl === "string" ? opened.data.fix.pullUrl : undefined;
    if (!merged.ok) {
      feedback.warning({ title: "The pull request is open", message: errorMessage(merged.data, "GitHub opened the pull request, but it was not merged."), next: "Use Merge pull request on this page, or merge it on GitHub.", action: pullUrl ? { label: "View pull request", href: pullUrl } : undefined });
      load();
      return;
    }
    feedback.success({ title: "Pull request merged", message: "The pull request is merged. Your site updates after it redeploys.", next: "Run a crawl later to confirm the finding is gone.", action: pullUrl ? { label: "View pull request", href: pullUrl } : undefined });
    load();
  }

  async function recheck() {
    await api("/api/crawls", "POST", {}, { progress: "Starting the crawl.", success: { title: "Crawl started", message: "A crawl has started.", next: "A fix is marked Fixed only after that crawl no longer shows the finding. This usually takes a few minutes." } });
  }

  if (fixes === null || !issuesReady) {
    return (
      <div className="fix-page" aria-busy="true" aria-label="Loading fixes">
        <div className="dash-card dash-skel" data-shape="bar"><span /><span /><span /></div>
        <div className="dash-card dash-skel" data-shape="rows"><span /><span /><span /></div>
      </div>
    );
  }

  const visibleIssues = issues.filter((issue) => {
    if (filter !== "all" && issue.severity !== filter) return false;
    const existing = fixes.find((fix) => fix.ruleId === issue.ruleId) ?? null;
    const complete = existing !== null && (existing.state === "merged" || existing.confirmation === "fixed");
    if (status === "complete" && !complete) return false;
    if (status === "open" && complete) return false;
    if (status === "pr" && existing?.state !== "pr_open") return false;
    const haystack = `${issue.title} ${issue.why} ${issue.pages.join(" ")}`.toLowerCase();
    return query.trim().length === 0 || haystack.includes(query.trim().toLowerCase());
  }).sort((left, right) => Number(right.severity === "attention") - Number(left.severity === "attention"));
  const severityByRule = new Map(issues.map((issue) => [issue.ruleId, issue.severity]));
  const visibleFixes = fixes.filter((fix) => filter === "all" || severityByRule.get(fix.ruleId) === filter);

  const criticalCount = issues.filter((issue) => issue.severity === "attention").length;
  const improveCount = issues.filter((issue) => issue.severity === "improvement").length;
  const groups = [
    { id: "attention" as const, label: "Critical", items: visibleIssues.filter((issue) => issue.severity === "attention") },
    { id: "improvement" as const, label: "Improvements", items: visibleIssues.filter((issue) => issue.severity === "improvement") },
  ];

  return (
    <div className="fix-page">
      <header className="dash-head">
        <div>
          <h1>Fixes</h1>
          <p className="dash-meta">{criticalCount} critical, {improveCount} improvements</p>
        </div>
        <div className="row">
          <Button disabled={scanBusy.length > 0} onClick={() => void runRepoScan()}>{scanBusy === "run" ? "Scanning the repository" : "Run repo scan"}</Button>
          <Button variant="secondary" disabled={scanBusy.length > 0} onClick={() => void confirmRepoScan()}>{scanBusy === "confirm" ? "Confirming the scan" : "Confirm scan"}</Button>
        </div>
      </header>
      {error.length > 0 ? <ErrorState title="The fixes could not be loaded" onRetry={load}>{error}</ErrorState> : null}
      {message.length > 0 ? <p role="status">{message}</p> : null}
      {conflict.length > 0 ? <pre className="notice is-warning">{conflict}</pre> : null}
      <section className="stack">
        <h2>From the latest crawl</h2>
        <p>One click accepts the fix, opens a pull request, and merges it. The site updates after it redeploys.</p>
        {scanReady ? null : (
          <div className="notice">
            <p>{scanMessage}</p>
          </div>
        )}
        {issues.length === 0 ? <EmptyState title="No fixable crawl issues">Run a crawl. Issues that can be fixed in the repository show up here.</EmptyState> : (
          <div className="fix-filters">
            <TextField label="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
            <div className="chip-scroll" role="group" aria-label="Filter fixes">
              <FilterChip selected={filter === "all"} onClick={() => setFilter("all")}>{`All ${issues.length}`}</FilterChip>
              <FilterChip selected={filter === "attention"} onClick={() => setFilter("attention")}>{`Critical ${criticalCount}`}</FilterChip>
              <FilterChip selected={filter === "improvement"} onClick={() => setFilter("improvement")}>{`Improvements ${improveCount}`}</FilterChip>
              <FilterChip selected={status === "open"} onClick={() => setStatus(status === "open" ? "all" : "open")}>Open</FilterChip>
              <FilterChip selected={status === "pr"} onClick={() => setStatus(status === "pr" ? "all" : "pr")}>Pull request</FilterChip>
              <FilterChip selected={status === "complete"} onClick={() => setStatus(status === "complete" ? "all" : "complete")}>Complete</FilterChip>
              {filter !== "all" || status !== "all" || query.length > 0 ? <Button variant="quiet" size="sm" onClick={() => { setFilter("all"); setStatus("all"); setQuery(""); }}>Clear all</Button> : null}
            </div>
          </div>
        )}
        {issues.length > 0 && visibleIssues.length === 0 ? <p>Nothing matches these filters.</p> : null}
        {groups.map((group) => group.items.length === 0 ? null : (
          <details key={group.id} className="fix-group" open>
            <summary>{group.label} <StatusChip tone={group.id === "attention" ? "attention" : "improve"} mark={false}>{String(group.items.length)}</StatusChip></summary>
            <ul className="fix-list">
              {group.items.map((issue) => {
                const existing = fixes.find((fix) => fix.ruleId === issue.ruleId) ?? null;
                const action = shipAction(issue.ruleId, existing?.state ?? null, scanReady);
                const complete = existing !== null && (existing.state === "merged" || existing.confirmation === "fixed");
                const path = issue.pages[0] ?? "";
                return (
                  <li key={issue.ruleId} className="dash-card fix-card">
                    <i className={issue.severity === "attention" ? "dot is-attention" : "dot is-improve"} aria-hidden="true" />
                    <div>
                      <h3>{issue.title}</h3>
                      <p className="dash-url" title={path}>{path}</p>
                      <p className="dash-note">{issue.why}</p>
                    </div>
                    {existing !== null ? <StatusChip tone={toneOf(existing)}>{labelOf(existing)}</StatusChip> : <StatusChip tone={issue.severity === "attention" ? "attention" : "improve"}>Open</StatusChip>}
                    {complete ? <span className="saved-mark">Fix applied</span> : action.kind === "ship" ? (
                      <Button size="sm" disabled={busyRule === issue.ruleId} onClick={() => { setDraftedFix(null); setStep("draft"); setPreview(issue); }}>{busyRule === issue.ruleId ? "Applying this fix" : action.label}</Button>
                    ) : action.kind === "blocked" ? <span>{scanMessage}</span> : <span>{action.label}</span>}
                  </li>
                );
              })}
            </ul>
          </details>
        ))}
      </section>
      {visibleFixes.length === 0 ? null : (
        <section className="stack">
          <h2>Pull requests</h2>
          <div className="ledger-wrap">
            <table className="ledger data-table">
              <thead>
                <tr>
                  <th scope="col">Fix</th>
                  <th scope="col">What needs attention</th>
                  <th scope="col" className="tight">Pages</th>
                  <th scope="col" className="tight">Status</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleFixes.map((fix) => {
                  const known = issues.find((issue) => issue.ruleId === fix.ruleId);
                  return (
                    <tr key={fix.fixId}>
                      <th scope="row" data-label="Fix">{known?.title ?? "Saved fix"}</th>
                      <td data-label="What needs attention">{known?.why ?? "This change is already saved."}</td>
                      <td className="tight" data-label="Pages">{fix.pages.length}</td>
                      <td className="tight" data-label="Status"><StatusChip tone={toneOf(fix)}>{labelOf(fix)}</StatusChip></td>
                      <td data-label="Action">
                        <div className="row">
                          <Button variant="secondary" onClick={() => void openDetail(fix)}>View changes</Button>
                          {fix.pullUrl !== null ? <a href={fix.pullUrl}>View pull request</a> : null}
                          {fix.state === "pr_open" ? <Button onClick={() => void act("/api/fixes/merge", fix)}>Merge</Button> : null}
                          {fix.state === "pr_open" ? <Button variant="destructive" onClick={() => void act("/api/fixes/close", fix)}>Close</Button> : null}
                          {fix.state === "merged" ? <Button variant="secondary" onClick={() => void act("/api/fixes/undo", fix)}>Undo</Button> : null}
                          {fix.state === "merged" ? <Button onClick={() => void recheck()}>Re-check site</Button> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {selected !== null ? (
            <div className="stack">
              <p>{selected.mergeSha !== null ? `Merge commit ${selected.mergeSha}.` : "Changes in this pull request."} {selected.revertUrl !== null ? "An undo pull request is open." : ""}</p>
              {selected.files.map((file) => (
                <div key={file.path} className="diff" aria-label={`Stored changes in ${file.path}`}>
                  <div className="diff-path">{file.path}</div>
                  {file.lines.map((line, index) => (
                    <div key={`${line.kind}-${index}`} className={`diff-line is-${line.kind}`}>
                      <span className="diff-mark">{line.kind === "add" ? "+" : line.kind === "del" ? "−" : line.kind === "skip" ? "…" : " "}</span>
                      <span>{line.text}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      )}
      <Dialog open={preview !== null} title={preview?.title ?? "Apply this fix"} onClose={() => { if (!running) setPreview(null); }} dismissible={!running}>
        {preview !== null ? (
          <div className="stack">
            <p>{preview.how}</p>
            <Stepper phase={running ? step : "draft"} />
            {draftedFix !== null ? draftedFix.files.map((file) => (
              <div key={file.path} className="diff" aria-label={`Changes in ${file.path}`}>
                <div className="diff-path">{file.path}</div>
                {file.lines.map((line, index) => (
                  <div key={`${line.kind}-${index}`} className={`diff-line is-${line.kind}`}>
                    <span className="diff-mark">{line.kind === "add" ? "+" : line.kind === "del" ? "−" : line.kind === "skip" ? "…" : " "}</span>
                    <span>{line.text}</span>
                  </div>
                ))}
              </div>
            )) : <p className="dash-note">Confirm to draft the change. The before and after lines appear here as soon as the draft is ready, then the same steps approve it, open the pull request, and merge it.</p>}
            <div className="row">
              <Button variant="secondary" disabled={running} onClick={() => setPreview(null)}>Cancel</Button>
              <Button loading={running} disabled={running} onClick={() => void acceptAndOpen(preview.ruleId)}>{running ? "Applying this fix" : "Confirm"}</Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

function issuesFrom(findings: unknown[], rules: unknown[]): Issue[] {
  const titles = new Map<string, string>();
  const reasons = new Map<string, string>();
  const fixes = new Map<string, string>();
  const severities = new Map<string, Severity>();
  for (const rule of rules) {
    if (!isRecord(rule) || typeof rule.id !== "string") {
      continue;
    }
    if (typeof rule.title === "string") {
      titles.set(rule.id, rule.title);
    }
    if (typeof rule.why === "string") {
      reasons.set(rule.id, rule.why);
    }
    if (typeof rule.how === "string") {
      fixes.set(rule.id, rule.how);
    }
    const severity = severityOf(rule.severity);
    if (severity !== null) {
      severities.set(rule.id, severity);
    }
  }
  const grouped = new Map<string, string[]>();
  for (const finding of findings) {
    if (!isRecord(finding) || typeof finding.ruleId !== "string") {
      continue;
    }
    const pages = Array.isArray(finding.paths) ? finding.paths.filter((path): path is string => typeof path === "string") : [];
    grouped.set(finding.ruleId, [...(grouped.get(finding.ruleId) ?? []), ...pages]);
    const severity = severityOf(finding.severity);
    if (severity === "attention" || (severity !== null && !severities.has(finding.ruleId))) {
      severities.set(finding.ruleId, severity);
    }
  }
  return [...grouped.entries()].map(([ruleId, pages]) => ({
    ruleId,
    title: titles.get(ruleId) ?? ruleId,
    why: reasons.get(ruleId) ?? "This is something visitors or search engines can miss.",
    how: fixes.get(ruleId) ?? "Open the page and correct it, or ask for a fix from this screen.",
    pages: [...new Set(pages)],
    severity: severities.get(ruleId) ?? "improvement",
  }));
}

function severityOf(value: unknown): Severity | null {
  return value === "attention" || value === "improvement" ? value : null;
}

function FilterChip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: string }) {
  return <button type="button" className={selected ? "chip-select is-selected" : "chip-select"} aria-pressed={selected} onClick={onClick}>{children}</button>;
}

function toneOf(fix: FixView): Tone {
  if (fix.confirmation === "fixed") return "good";
  if (fix.state === "failed") return "attention";
  if (fix.state === "merged") return "improve";
  return "unknown";
}

function labelOf(fix: FixView): string {
  if (fix.confirmation === "fixed" || fix.state === "merged") return "Complete";
  if (fix.confirmation === "unconfirmed") return "Complete, waiting for the next crawl";
  if (fix.state === "pr_open") return "Pull request open";
  if (fix.state === "closed") return "Closed";
  if (fix.state === "reverted") return "Undo";
  if (fix.state === "failed") return "Failed";
  if (fix.state === "approved") return "Approved";
  return "Draft";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFix(value: unknown): value is FixView {
  if (!isRecord(value) || typeof value.fixId !== "string" || typeof value.ruleId !== "string" || !Array.isArray(value.files)) {
    return false;
  }
  return true;
}
