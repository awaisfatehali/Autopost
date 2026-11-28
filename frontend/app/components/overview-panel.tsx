"use client";

import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { Button } from "./ui/button";

type Run = {
  finishedAt: string | null;
  counts: { attention: number; improvements: number; pages: number };
  comparison: { baseline: boolean; previousFinishedAt: string | null; fixed: unknown[]; fresh: unknown[] };
  message: string;
};
type Finding = { ruleId: string; severity: string; paths: string[] };
type Rule = { id: string; title: string; severity: string; why: string; how: string };

const sampleFindings: Finding[] = [
  { ruleId: "title.missing", severity: "attention", paths: ["/contact"] },
  { ruleId: "image.alt-missing", severity: "attention", paths: ["/"] },
];

export function OverviewPanel({ allowSample = false }: { allowSample?: boolean }) {
  const [run, setRun] = useState<Run | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [sample, setSample] = useState(false);

  useEffect(() => {
    void api("/api/crawls/current", "GET").then((result) => {
      if (!isRecord(result.data)) {
        return;
      }
      if (isRun(result.data.run)) {
        setRun(result.data.run);
      }
      if (Array.isArray(result.data.findings)) {
        setFindings(result.data.findings.filter(isFinding));
      }
      if (Array.isArray(result.data.rules)) {
        setRules(result.data.rules.filter(isRule));
      }
    });
  }, []);

  const copy = new Map(rules.map((rule) => [rule.id, rule]));
  const shown = (sample ? sampleFindings : findings.filter((finding) => finding.severity === "attention")).slice(0, 5);
  const attention = sample ? 1 : run?.counts.attention ?? 0;

  return (
    <div className="stack">
      <header className="page-head">
        <h1>Overview</h1>
      </header>
      {run === null && !sample ? <p>No crawl yet. Start one from Crawl and audit after the client profile is saved.</p> : null}
      {run !== null || sample ? (
        <section className="panel stack">
          <h2>{attention === 0 ? "No urgent problems found" : `${attention} ${attention === 1 ? "page needs" : "pages need"} attention`}</h2>
          <p>{sample ? "Sample data is showing. It is not a crawl of the client site." : comparisonSentence(run)}</p>
          {run !== null && !sample ? <p className="quiet">Last crawl {run.finishedAt === null ? "in progress" : new Date(run.finishedAt).toLocaleString()}.</p> : null}
          <h3>Fix these first</h3>
          {shown.length === 0 ? <p>Nothing urgent is waiting.</p> : (
            <ul className="stack">{shown.map((finding) => {
              const rule = copy.get(finding.ruleId);
              return (
                <li key={`${finding.ruleId}-${finding.paths[0] ?? ""}`}>
                  <strong>{rule?.title ?? finding.ruleId}</strong>
                  <span className="quiet"> {finding.paths[0] ?? "/"}</span>
                  <p className="prose"><strong>What needs attention. </strong>{rule?.why ?? "This is something visitors or search engines can miss."}</p>
                  <p className="prose"><strong>How to fix it. </strong>{rule?.how ?? "Open the page and correct it."}</p>
                </li>
              );
            })}</ul>
          )}
        </section>
      ) : null}
      {allowSample ? <Button variant="secondary" onClick={() => setSample((value) => !value)}>{sample ? "Show the latest crawl" : "Load sample data"}</Button> : null}
    </div>
  );
}

function comparisonSentence(run: Run | null): string {
  if (run === null || run.comparison.baseline || run.comparison.previousFinishedAt === null) {
    return "This is the first crawl for this site, so there is nothing earlier to compare.";
  }
  return `Since your last crawl on ${new Date(run.comparison.previousFinishedAt).toLocaleDateString()}: ${run.comparison.fixed.length} fixed, ${run.comparison.fresh.length} new.`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRun(value: unknown): value is Run {
  return isRecord(value) && isRecord(value.counts) && isRecord(value.comparison);
}

function isFinding(value: unknown): value is Finding {
  return isRecord(value) && typeof value.ruleId === "string" && typeof value.severity === "string";
}

function isRule(value: unknown): value is Rule {
  return isRecord(value) && typeof value.id === "string" && typeof value.title === "string" && typeof value.why === "string" && typeof value.how === "string";
}
