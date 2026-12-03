"use client";

import { useState } from "react";

import { api, errorMessage } from "../lib/api";
import { textLimit } from "../lib/fixable";
import { reviewActions } from "../lib/review";
import { Stamp } from "./ui/approval";
import { Button } from "./ui/button";
import { Drawer } from "./ui/overlay";
import { Stepper } from "./ui/stepper";
import type { FixPhase } from "./ui/types";

type DiffLine = { kind: "add" | "del" | "ctx" | "skip"; text: string; oldNo?: number; newNo?: number };

export type FixView = {
  fixId: string;
  ruleId: string;
  state: string;
  pages: string[];
  folds: string[];
  files: { path: string; lines: DiffLine[] }[];
  proposal: string | null;
  contentHash: string;
  approvedHash: string | null;
  pullUrl: string | null;
  warnings: string[];
  failure: string | null;
  confirmation: "fixed" | "unconfirmed" | null;
  mergeSha: string | null;
  revertUrl: string | null;
  updatedAt: string;
};

export function FixReview({
  fix,
  repo,
  open,
  onClose,
  onChange,
  publishLabel = "Open and merge",
}: {
  fix: FixView;
  repo: string;
  open: boolean;
  onClose: () => void;
  onChange: (fix: FixView) => void;
  publishLabel?: string;
}) {
  const [selected, setSelected] = useState<string[]>(fix.folds);
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(fix.files.map((file) => [file.path, fix.proposal ?? ""])));
  const [message, setMessage] = useState(fix.failure ?? "");
  const [busy, setBusy] = useState(false);
  const [stamped, setStamped] = useState(fix.state === "approved" || fix.state === "pr_open" || fix.state === "merged");
  const [dirty, setDirty] = useState(false);
  const limit = textLimit(fix.ruleId);
  const actions = reviewActions(fix.state, dirty);
  const editable = fix.ruleId.startsWith("title.") || fix.ruleId.startsWith("description.") || fix.ruleId === "image.alt-missing";

  async function redraft(nextValues: Record<string, string>, nextPages: string[], confirmCanonical = false) {
    setBusy(true);
    const result = await api("/api/fixes/draft", "POST", { ruleId: fix.ruleId, pages: nextPages, values: nextValues, confirmCanonical });
    setBusy(false);
    if (result.status !== 200 || !isFixResult(result.data)) {
      setMessage(errorMessage(result.data, "The draft was not updated."));
      return;
    }
    setStamped(false);
    setDirty(false);
    setMessage("");
    onChange(result.data.fix);
  }

  async function approve() {
    setBusy(true);
    const result = await api("/api/fixes/approve", "POST", { fixId: fix.fixId, hash: fix.contentHash });
    setBusy(false);
    if (result.status !== 200 || !isFixResult(result.data)) {
      setMessage(errorMessage(result.data, "The fix was not approved."));
      return;
    }
    setStamped(true);
    setMessage(`Approved ${new Date().toLocaleString()}.`);
    onChange(result.data.fix);
  }

  async function openPull() {
    setBusy(true);
    const result = await api("/api/fixes/open", "POST", { fixId: fix.fixId }, { progress: "Opening the pull request." });
    if (result.status !== 200 || !isFixResult(result.data)) {
      setBusy(false);
      return;
    }
    const merged = await api("/api/fixes/merge", "POST", { fixId: fix.fixId }, { progress: "Merging the pull request.", success: { title: "Pull request merged", message: "The pull request is merged. Your site updates after it redeploys.", next: "Run a crawl later to confirm the finding is gone." } });
    setBusy(false);
    if (!merged.ok || !isFixResult(merged.data)) {
      onChange(result.data.fix);
      return;
    }
    setMessage("");
    onChange(merged.data.fix);
  }

  return (
    <Drawer open={open} title="Review changes" onClose={onClose}>
      <p>This will update {selected.length} {selected.length === 1 ? "page" : "pages"} in {repo}. Opening the pull request also merges it.</p>
      <Stepper phase={phaseOf(fix.state)} />
      {stamped ? <Stamp animate /> : null}
      <fieldset>
        <legend>Pages</legend>
        {fix.pages.map((page, index) => {
          const fold = fix.folds[index] ?? page;
          return (
            <label key={fold}>
              <input
                type="checkbox"
                checked={selected.includes(fold)}
                onChange={(event) => {
                  const next = event.target.checked ? [...selected, fold] : selected.filter((item) => item !== fold);
                  setSelected(next);
                  void redraft(values, next);
                }}
              />
              {page}
            </label>
          );
        })}
      </fieldset>
      {editable ? fix.files.map((file) => {
        const value = values[file.path] ?? "";
        return (
          <label key={file.path}>
            {file.path}
            <textarea
              value={value}
              maxLength={limit}
              onChange={(event) => {
                setValues({ ...values, [file.path]: event.target.value });
                setDirty(true);
                setStamped(false);
              }}
              onBlur={() => void redraft(values, selected, fix.warnings.length > 0)}
            />
            <span>{value.length} / {limit}</span>
          </label>
        );
      }) : null}
      {fix.warnings.map((warning) => (
        <p key={warning} className="notice is-warning" role="status">{warning}</p>
      ))}
      {fix.files.map((file) => (
        <div key={file.path} className="diff" aria-label={`Changes in ${file.path}`}>
          <div className="diff-path">{file.path}</div>
          {file.lines.map((line, index) => (
            <div key={`${line.kind}-${index}`} className={`diff-line is-${line.kind}`}>
              {line.kind === "skip" ? <span>{line.text}</span> : (
                <>
                  <span>{line.oldNo ?? ""}</span>
                  <span>{line.newNo ?? ""}</span>
                  <span className="diff-mark">{line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}</span>
                  <span>{line.text}</span>
                </>
              )}
            </div>
          ))}
        </div>
      ))}
      {message.length > 0 ? <p role="status">{message}</p> : null}
      <div className="row">
        <Button variant="secondary" disabled={busy || !actions.approveEnabled} onClick={() => void approve()}>Approve</Button>
        <Button disabled={busy || !actions.openEnabled} onClick={() => void openPull()}>{busy ? (publishLabel === "Add to website" ? "Adding to the website" : "Merging the pull request") : publishLabel}</Button>
        {fix.pullUrl !== null ? <a href={fix.pullUrl}>View pull request</a> : null}
      </div>
    </Drawer>
  );
}

function phaseOf(state: string): FixPhase {
  if (state === "approved") return "approved";
  if (state === "pr_open") return "pr";
  if (state === "merged") return "merged";
  if (state === "reverted" || state === "closed") return "undone";
  return "draft";
}

function isFixResult(data: unknown): data is { fix: FixView } {
  return typeof data === "object" && data !== null && "fix" in data && typeof data.fix === "object" && data.fix !== null && "fixId" in data.fix;
}
