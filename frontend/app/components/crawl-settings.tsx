"use client";

import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { Button } from "./ui/button";

type Limits = {
  pageCap: number;
  maxDepth: number;
  jobTimeoutMs: number;
  concurrency: number;
  delayMs: number;
  requestTimeoutMs: number;
  maxResponseBytes: number;
};

export function CrawlSettings() {
  const [limits, setLimits] = useState<Limits>({
    pageCap: 200,
    maxDepth: 4,
    jobTimeoutMs: 600000,
    concurrency: 3,
    delayMs: 250,
    requestTimeoutMs: 10000,
    maxResponseBytes: 1000000,
  });
  const [message, setMessage] = useState("");

  useEffect(() => {
    void api("/api/crawls", "GET").then((result) => {
      if (isRecord(result.data) && isLimits(result.data.limits)) {
        setLimits(result.data.limits);
      }
    });
  }, []);

  return (
    <section id="crawl-limits" className="dash-card">
      <h2>Crawl limits</h2>
      <p className="quiet">The page cap cannot go above 200. A crawl stops at 10 minutes unless you set a shorter limit.</p>
      <div className="grid-2">
        <NumberField label="Page cap" value={limits.pageCap} onChange={(pageCap) => setLimits({ ...limits, pageCap })} />
        <NumberField label="Max depth" value={limits.maxDepth} onChange={(maxDepth) => setLimits({ ...limits, maxDepth })} />
        <NumberField label="Job timeout (ms)" value={limits.jobTimeoutMs} onChange={(jobTimeoutMs) => setLimits({ ...limits, jobTimeoutMs })} />
        <NumberField label="Concurrency" value={limits.concurrency} onChange={(concurrency) => setLimits({ ...limits, concurrency })} />
        <NumberField label="Delay (ms)" value={limits.delayMs} onChange={(delayMs) => setLimits({ ...limits, delayMs })} />
        <NumberField label="Request timeout (ms)" value={limits.requestTimeoutMs} onChange={(requestTimeoutMs) => setLimits({ ...limits, requestTimeoutMs })} />
      </div>
      {message.length > 0 ? <p role="status">{message}</p> : null}
      <Button type="button" onClick={() => {
        void api("/api/settings/crawl", "PUT", limits, { success: { title: "Crawl limits saved", message: "The crawl limits are saved.", next: "The next crawl uses these limits." } });
      }}>Save crawl limits</Button>
    </section>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="field">
      {label}
      <input type="number" value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isLimits(value: unknown): value is Limits {
  return isRecord(value) && typeof value.pageCap === "number";
}
