"use client";

import { useEffect, useState } from "react";

import { api, errorMessage } from "../lib/api";
import { Button } from "./ui/button";
import { Dialog } from "./ui/overlay";

export const REPO_SCAN_EVENT = "autopost-repo-scan";

type ScanState = { ready: boolean; message: string };

export function RepoScanButton() {
  const [scan, setScan] = useState<ScanState | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"" | "run" | "confirm">("");
  const [note, setNote] = useState("");

  function readScan() {
    void api("/api/scan", "GET", undefined, { silent: true }).then((result) => {
      if (!isRecord(result.data)) return;
      const ready = result.data.ready === true;
      const message = typeof result.data.message === "string" ? result.data.message : "";
      setScan({ ready, message });
    });
  }

  useEffect(() => {
    readScan();
    window.addEventListener(REPO_SCAN_EVENT, readScan);
    return () => window.removeEventListener(REPO_SCAN_EVENT, readScan);
  }, []);

  async function runScan() {
    setBusy("run");
    setNote("");
    const result = await api("/api/scan", "POST", undefined, { progress: "Comparing crawled pages with the repository.", silent: true });
    setBusy("");
    if (!result.ok || !isRecord(result.data)) {
      setNote(errorMessage(result.data, "The repo scan did not finish."));
      return;
    }
    const verified = typeof result.data.verified === "number" ? result.data.verified : 0;
    const total = typeof result.data.total === "number" ? result.data.total : 0;
    setScan({ ready: false, message: "The repo scan is waiting for confirmation." });
    setNote(`${verified} of ${total} pages match a file in the repository. Confirm the scan to use it.`);
    window.dispatchEvent(new Event(REPO_SCAN_EVENT));
  }

  async function confirmScan() {
    setBusy("confirm");
    const result = await api("/api/scan/confirm", "POST", undefined, { silent: true });
    setBusy("");
    if (!result.ok) {
      setNote(errorMessage(result.data, "The scan was not confirmed."));
      return;
    }
    setScan({ ready: true, message: "" });
    setNote("The repo scan is confirmed.");
    window.dispatchEvent(new Event(REPO_SCAN_EVENT));
  }

  const ready = scan?.ready === true;
  const tone = scan === null ? "" : ready ? "is-current" : "is-stale";
  const status = scan === null
    ? "Checking the repo scan."
    : note.length > 0
      ? note
      : ready
        ? "This repo scan is current."
        : scan.message.length > 0
          ? scan.message
          : "Run the repo scan, then confirm it.";

  return (
    <>
      <button
        type="button"
        className={`btn btn-sm ops-scan ${tone}`.trim()}
        aria-label={scan === null ? "Repo scan" : ready ? "Repo scan, current" : "Repo scan, out of date"}
        onClick={() => { setNote(""); setOpen(true); }}
      >
        Repo scan
      </button>
      <Dialog open={open} title="Repo scan" onClose={() => { if (busy.length === 0) setOpen(false); }} dismissible={busy.length === 0}>
        <p>{status}</p>
        <div className="row">
          <Button type="button" variant="secondary" loading={busy === "run"} disabled={busy.length > 0} onClick={() => void runScan()}>{busy === "run" ? "Scanning the repository" : "Run repo scan"}</Button>
          <Button type="button" loading={busy === "confirm"} disabled={busy.length > 0} onClick={() => void confirmScan()}>{busy === "confirm" ? "Confirming the scan" : "Confirm scan"}</Button>
          <Button type="button" variant="secondary" disabled={busy.length > 0} onClick={() => setOpen(false)}>Close</Button>
        </div>
      </Dialog>
    </>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
