"use client";

import { useCallback, useEffect, useState } from "react";

import { Check } from "lucide-react";

import { useFeedback } from "./feedback";
import { api } from "../lib/api";

type Settings = {
  models: { fast: string; writer: string; research: string };
  allowPaid: boolean;
  tokenBudget: number;
  costBudget: number;
  schedule: { day: string; time: string; timezone: string; enabled: boolean };
  emailRecipients: string[];
};

type AuditRow = { action: string; actor: string; at: string; details: unknown };
type UsageRow = { task: string; model: string; status: string; promptTokens: number | null; completionTokens: number | null; cost: number | null; costState: string; at: string };
type MonthRow = { task: string; tokens: number; cost: number; unknownCost: number };

const empty: Settings = {
  models: { fast: "", writer: "", research: "" },
  allowPaid: false,
  tokenBudget: 200000,
  costBudget: 2,
  schedule: { day: "monday", time: "08:00", timezone: "Asia/Karachi", enabled: false },
  emailRecipients: [],
};

export function SettingsForm() {
  const feedback = useFeedback();
  const [settings, setSettings] = useState<Settings>(empty);
  const [message, setMessage] = useState("");
  const [action, setAction] = useState("");
  const [task, setTask] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [usage, setUsage] = useState<UsageRow[]>([]);
  const [month, setMonth] = useState<MonthRow[]>([]);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(false);
  const [baseline, setBaseline] = useState("");

  const loadLogs = useCallback(() => {
    const auditQuery = new URLSearchParams();
    const usageQuery = new URLSearchParams();
    if (action.length > 0) auditQuery.set("action", action);
    if (task.length > 0) usageQuery.set("task", task);
    if (from.length > 0) {
      auditQuery.set("from", from);
      usageQuery.set("from", from);
    }
    if (to.length > 0) {
      auditQuery.set("to", to);
      usageQuery.set("to", to);
    }
    void api(`/api/logs/audit?${auditQuery.toString()}`, "GET").then((result) => {
      if (isRecord(result.data) && Array.isArray(result.data.rows)) {
        setAudit(result.data.rows.filter(isAudit));
      }
    });
    void api(`/api/logs/usage?${usageQuery.toString()}`, "GET").then((result) => {
      if (isRecord(result.data) && Array.isArray(result.data.rows)) {
        setUsage(result.data.rows.filter(isUsage));
      }
      if (isRecord(result.data) && Array.isArray(result.data.month)) {
        setMonth(result.data.month.filter(isMonth));
      }
    });
  }, [action, task, from, to]);

  useEffect(() => {
    void api("/api/settings", "GET").then((result) => {
      if (isRecord(result.data) && isSettings(result.data.settings)) {
        setSettings(result.data.settings);
        setBaseline(JSON.stringify(result.data.settings));
        setSaved(true);
      }
      setReady(true);
    });
    loadLogs();
  }, [loadLogs]);

  if (!ready) {
    return (
      <div className="record" aria-busy="true" aria-label="Loading settings">
        <div className="dash-card dash-skel" data-shape="rows"><span /><span /><span /></div>
        <div className="dash-card dash-skel" data-shape="rows"><span /><span /><span /></div>
      </div>
    );
  }

  return (
    <div className="record">
      <header className="dash-head">
        <div>
          <h1>Settings</h1>
          <p className="dash-meta">Models, the weekly schedule, and the activity log.</p>
        </div>
        {saved ? <span className="saved-mark"><Check size={16} aria-hidden="true" /> Saved</span> : <span className="saved-mark">Unsaved changes</span>}
      </header>
      {message.length > 0 ? <p className="banner" role="status">{message}</p> : null}
      <div className="record-layout">
      <nav className="record-nav" aria-label="Settings sections">
        <a href="#models">AI</a>
        <a href="#schedule">Schedule</a>
        <a href="#activity">Activity</a>
        <a href="#crawl-limits">Crawl</a>
      </nav>
      <div className="record-main">
      <section id="models" className="dash-card">
        <h2>Models and budget</h2>
        <p className="quiet">One model for each job. A paid model stays off until you allow it.</p>
        <div className="grid-2">
          <Text label="Fast model" saved={saved && settings.models.fast.length > 0} value={settings.models.fast} onChange={(value) => { setSaved(false); setSettings({ ...settings, models: { ...settings.models, fast: value } }); }} />
          <Text label="Writer model" saved={saved && settings.models.writer.length > 0} value={settings.models.writer} onChange={(value) => { setSaved(false); setSettings({ ...settings, models: { ...settings.models, writer: value } }); }} />
          <Text label="Research model" saved={saved && settings.models.research.length > 0} value={settings.models.research} onChange={(value) => { setSaved(false); setSettings({ ...settings, models: { ...settings.models, research: value } }); }} />
          <Text label="Daily token budget" saved={saved} value={String(settings.tokenBudget)} onChange={(value) => { setSaved(false); setSettings({ ...settings, tokenBudget: Number(value) }); }} />
          <Text label="Daily cost budget (USD)" saved={saved} value={String(settings.costBudget)} onChange={(value) => { setSaved(false); setSettings({ ...settings, costBudget: Number(value) }); }} />
        </div>
        <label className="label-row">
          <input type="checkbox" checked={settings.allowPaid} onChange={(event) => { setSaved(false); setSettings({ ...settings, allowPaid: event.target.checked }); }} />
          <span>Allow a paid model</span>
          {saved ? <span className="saved-mark"><Check size={14} aria-hidden="true" /> Saved</span> : null}
        </label>
      </section>
      <section id="schedule" className="dash-card">
        <h2>Weekly schedule</h2>
        <p className="quiet">Saved for later. The weekly crawl does not run from this page yet.</p>
        <div className="grid-2">
        <label>
          Day
          <select value={settings.schedule.day} onChange={(event) => { setSaved(false); setSettings({ ...settings, schedule: { ...settings.schedule, day: event.target.value } }); }}>
            {["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => <option key={day} value={day}>{day}</option>)}
          </select>
        </label>
        <Text label="Time" saved={saved && settings.schedule.time.length > 0} value={settings.schedule.time} onChange={(value) => { setSaved(false); setSettings({ ...settings, schedule: { ...settings.schedule, time: value } }); }} />
        <Text label="Time zone" saved={saved && settings.schedule.timezone.length > 0} value={settings.schedule.timezone} onChange={(value) => { setSaved(false); setSettings({ ...settings, schedule: { ...settings.schedule, timezone: value } }); }} />
        </div>
        <label className="label-row">
          <input type="checkbox" checked={settings.schedule.enabled} onChange={(event) => { setSaved(false); setSettings({ ...settings, schedule: { ...settings.schedule, enabled: event.target.checked } }); }} />
          <span>Scheduler on</span>
          {saved ? <span className="saved-mark"><Check size={14} aria-hidden="true" /> Saved</span> : null}
        </label>
        <label>
          <span className="label-row">Email recipients{saved ? <span className="saved-mark"><Check size={14} aria-hidden="true" /> Saved</span> : null}</span>
          <textarea value={settings.emailRecipients.join("\n")} onChange={(event) => { setSaved(false); setSettings({ ...settings, emailRecipients: event.target.value.split("\n").map((item) => item.trim()).filter((item) => item.length > 0) }); }} />
        </label>
        {!saved ? <div className="save-bar">
          <span>Unsaved changes</span>
          <button type="button" className="btn btn-secondary" onClick={() => { if (baseline.length > 0) { setSettings(JSON.parse(baseline) as Settings); setSaved(true); } }}>Discard</button>
          <button type="button" className="btn btn-primary" onClick={() => {
            void api("/api/settings", "PUT", settings, { success: { title: "Settings saved", message: "Your settings are saved.", next: "They apply to the next crawl and AI task." } }).then((result) => {
              if (result.ok) { setSaved(true); setBaseline(JSON.stringify(settings)); }
            });
          }}>Save settings</button>
        </div> : null}
        <div className="row">
          <button className="btn btn-secondary" type="button" onClick={() => {
            void api("/api/settings/test-ai", "POST", undefined, { progress: "Testing the AI connection.", success: { title: "AI connection works", message: "The model answered.", next: "You can use AI drafts and fixes." } }).then(() => loadLogs());
          }}>Test AI connection</button>
          <button className="btn btn-secondary" type="button" onClick={() => {
            void api("/api/settings/test-github", "POST", undefined, { progress: "Testing the GitHub connection." }).then((result) => {
              const note = isRecord(result.data) && typeof result.data.message === "string" ? result.data.message : "The installation can create branches and pull requests.";
              if (result.ok) feedback.success({ title: "GitHub connection checked", message: note, next: "No branch was created." });
            });
          }}>Test GitHub connection</button>
        </div>
      </section>
      <section id="activity" className="dash-card">
        <h2>This month</h2>
        {month.length === 0 ? <p>No AI usage this month.</p> : (
          <table className="ledger data-table">
            <thead><tr><th scope="col">Task</th><th scope="col">Tokens</th><th scope="col">Cost</th><th scope="col">Unknown cost rows</th></tr></thead>
            <tbody>
              {month.map((row) => (
                <tr key={row.task}><td data-label="Task">{row.task}</td><td data-label="Tokens">{row.tokens}</td><td data-label="Cost">{row.cost}</td><td data-label="Unknown cost rows">{row.unknownCost}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="dash-card">
        <h2>Logs</h2>
        <div className="grid-2">
          <Text label="Audit action" value={action} onChange={setAction} />
          <Text label="AI task" value={task} onChange={setTask} />
          <Text label="From" value={from} onChange={setFrom} />
          <Text label="To" value={to} onChange={setTo} />
        </div>
        <button className="secondary" type="button" onClick={loadLogs}>Filter logs</button>
        <h3>Audit log</h3>
        <LogTable rows={audit.map((row) => [row.at, row.action, row.actor])} />
        <h3>AI usage</h3>
        <LogTable rows={usage.map((row) => [row.at, row.task, row.status, row.costState === "unknown" ? "unknown" : String(row.cost)])} />
      </section>
      </div>
      </div>
    </div>
  );
}

function Text({ label, value, onChange, saved = false }: { label: string; value: string; onChange: (value: string) => void; saved?: boolean }) {
  return (
    <label>
      <span className="label-row">{label}{saved ? <span className="saved-mark"><Check size={14} aria-hidden="true" /> Saved</span> : null}</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function LogTable({ rows }: { rows: string[][] }) {
  if (rows.length === 0) {
    return <p>No rows.</p>;
  }
  return (
    <div className="ledger-wrap">
      <table className="ledger data-table">
        <tbody>
          {rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={`${index}-${cellIndex}`}>{cell}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSettings(value: unknown): value is Settings {
  return isRecord(value) && isRecord(value.models) && isRecord(value.schedule) && typeof value.allowPaid === "boolean";
}

function isAudit(value: unknown): value is AuditRow {
  return isRecord(value) && typeof value.action === "string" && typeof value.at === "string" && typeof value.actor === "string";
}

function isUsage(value: unknown): value is UsageRow {
  return isRecord(value) && typeof value.task === "string" && typeof value.at === "string";
}

function isMonth(value: unknown): value is MonthRow {
  return isRecord(value) && typeof value.task === "string" && typeof value.tokens === "number" && typeof value.cost === "number";
}
