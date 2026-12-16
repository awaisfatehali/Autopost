"use client";

import { useCallback, useEffect, useState } from "react";

import { Check } from "lucide-react";

import { useFeedback } from "./feedback";
import { useRole } from "./role";
import { LoadingSpinner } from "./ui/loading-spinner";
import { api } from "../lib/api";
import { dueKey, usePublishDue } from "../lib/publish-due";
import { blogWait, socialWaits } from "../lib/schedule-clock";

type Settings = {
  models: { fast: string; writer: string; research: string };
  allowPaid: boolean;
  tokenBudget: number;
  costBudget: number;
  schedule: { day: string; time: string; timezone: string; enabled: boolean };
  autopost: {
    timezone: string;
    blog: { enabled: boolean; day: string; time: string; on: string | null };
    social: { enabled: boolean; postsPerDay: number; times: string[]; starts: string[] };
  };
  emailRecipients: string[];
};

type AuditRow = { action: string; actor: string; at: string; details: unknown };
type UsageRow = { task: string; model: string; status: string; promptTokens: number | null; completionTokens: number | null; cost: number | null; costState: string; at: string };
type MonthRow = { task: string; tokens: number; cost: number; unknownCost: number };

const SOCIAL_TIMES = ["09:00", "12:00", "15:00", "18:00"];
const HOURS = Array.from({ length: 12 }, (_, index) => String(index + 1));
const MINUTES = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, "0"));

const empty: Settings = {
  models: { fast: "", writer: "", research: "" },
  allowPaid: false,
  tokenBudget: 200000,
  costBudget: 2,
  schedule: { day: "monday", time: "08:00", timezone: "Asia/Karachi", enabled: false },
  autopost: {
    timezone: "Asia/Karachi",
    blog: { enabled: false, day: "monday", time: "08:00", on: null },
    social: { enabled: false, postsPerDay: 1, times: ["12:00"], starts: [] },
  },
  emailRecipients: [],
};

export function SettingsForm() {
  const feedback = useFeedback();
  const admin = useRole() === "admin";
  const [settings, setSettings] = useState<Settings>(empty);
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(() => new Date());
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
  const [autopostOpen, setAutopostOpen] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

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
        const next = withAutopost(result.data.settings);
        setSettings(next);
        setBaseline(JSON.stringify(next));
        setSaved(true);
      }
      setReady(true);
    });
    if (admin) loadLogs();
  }, [admin, loadLogs]);

  useEffect(() => {
    if (!ready || window.location.hash !== "#blog-schedule") return;
    setAutopostOpen(true);
    document.getElementById("blog-schedule")?.scrollIntoView({ block: "start" });
  }, [ready]);

  const blogLine = settings.autopost.blog.enabled ? blogWait(settings.autopost.blog.on, settings.autopost.blog.time, settings.autopost.timezone, now) : "";
  const socialLines = settings.autopost.social.enabled ? socialWaits(settings.autopost.social.times, settings.autopost.social.starts, settings.autopost.timezone, now, saved) : [];
  usePublishDue(saved, dueKey([blogLine, ...socialLines]));

  if (!ready) {
    return (
      <div className="record" aria-busy="true">
        <LoadingSpinner label="Loading settings" />
      </div>
    );
  }

  return (
    <div className="record">
      <header className="dash-head">
        <div>
          <h1>Settings</h1>
          <p className="dash-meta">{admin ? "Models, autopost, and the activity log." : "Models and autopost."}</p>
        </div>
        {saved ? <span className="saved-mark"><Check size={16} aria-hidden="true" /> Saved</span> : <span className="saved-mark">Unsaved changes</span>}
      </header>
      {message.length > 0 ? <p className="banner" role="status">{message}</p> : null}
      <div className="record-main">
      <details id="models" className="dash-card fold">
        <summary><h2>AI</h2></summary>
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
      </details>
      <details id="schedule" className="dash-card fold" open={autopostOpen} onToggle={(event) => setAutopostOpen(event.currentTarget.open)}>
        <summary><h2>Autopost</h2></summary>
        <p className="quiet">One time zone for the weekly blog and for social posts.</p>
        <Text label="Time zone" saved={saved && settings.autopost.timezone.length > 0} value={settings.autopost.timezone} onChange={(value) => { setSaved(false); setSettings({ ...settings, autopost: { ...settings.autopost, timezone: value } }); }} />
        <h3 id="blog-schedule">Blog</h3>
        <label className="label-row">
          <input type="checkbox" checked={settings.autopost.blog.enabled} onChange={(event) => { setSaved(false); setSettings({ ...settings, autopost: { ...settings.autopost, blog: { ...settings.autopost.blog, enabled: event.target.checked } } }); }} />
          <span>Schedule the next blog</span>
          {saved ? <span className="saved-mark"><Check size={14} aria-hidden="true" /> Saved</span> : null}
        </label>
        <p className="quiet">Choose the date and time for the next post. When that time arrives, the open page writes the article and merges it. After it is published, choose the date and time for the following week. A post you start with Write this waits for your confirmation.</p>
        {blogLine.length > 0 ? <p className="quiet">{blogLine}</p> : null}
        <div className="grid-2">
          <div className="field">
            <span className="label-row">Date{saved && settings.autopost.blog.on !== null ? <span className="saved-mark"><Check size={14} aria-hidden="true" /> Saved</span> : null}</span>
            <input type="date" aria-label="Blog date" value={settings.autopost.blog.on ?? ""} onChange={(event) => {
              const on = event.target.value;
              setSaved(false);
              setSettings({ ...settings, autopost: { ...settings.autopost, blog: { ...settings.autopost.blog, on: /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : null } } });
            }} />
          </div>
          <TimeSelect label="Time" saved={saved && settings.autopost.blog.time.length > 0} value={settings.autopost.blog.time} onChange={(value) => { setSaved(false); setSettings({ ...settings, autopost: { ...settings.autopost, blog: { ...settings.autopost.blog, time: value } } }); }} />
        </div>
        <h3>Social</h3>
        <label className="label-row">
          <input type="checkbox" checked={settings.autopost.social.enabled} onChange={(event) => { setSaved(false); setSettings({ ...settings, autopost: { ...settings.autopost, social: { ...settings.autopost.social, enabled: event.target.checked } } }); }} />
          <span>Social autopost</span>
        </label>
        <p className="quiet">When this is on, a short post is researched and published at each time. Turn it off and the next posts stop. <a href="/profile#social">Connect Facebook and Instagram from the client profile</a> first.</p>
        <label>
          Posts a day
          <select value={String(settings.autopost.social.postsPerDay)} onChange={(event) => { setSaved(false); setSettings({ ...settings, autopost: { ...settings.autopost, social: resizeSocial(settings.autopost.social, Number(event.target.value)) } }); }}>
            {[1, 2, 3, 4].map((count) => <option key={count} value={count}>{count}</option>)}
          </select>
        </label>
        <div className="grid-2">
          {settings.autopost.social.times.map((time, index) => (
            <TimeSelect key={index} label={`Post ${index + 1} time`} saved={saved && time.length > 0} value={time} onChange={(value) => {
              const times = settings.autopost.social.times.map((item, itemIndex) => itemIndex === index ? value : item);
              setSaved(false);
              setSettings({ ...settings, autopost: { ...settings.autopost, social: { ...settings.autopost.social, times } } });
            }} />
          ))}
        </div>
        {settings.autopost.social.enabled ? (
          <div className="stack">
            {socialLines.map((line, index) => <p key={index} className="quiet">{line}</p>)}
          </div>
        ) : null}
        <label>
          <span className="label-row">Email recipients{saved ? <span className="saved-mark"><Check size={14} aria-hidden="true" /> Saved</span> : null}</span>
          <textarea value={settings.emailRecipients.join("\n")} onChange={(event) => { setSaved(false); setSettings({ ...settings, emailRecipients: event.target.value.split("\n").map((item) => item.trim()).filter((item) => item.length > 0) }); }} />
        </label>
        {!saved ? <div className="save-bar">
          <span>Unsaved changes</span>
          <button type="button" className="btn btn-secondary" onClick={() => { if (baseline.length > 0) { setSettings(JSON.parse(baseline) as Settings); setSaved(true); } }}>Discard</button>
          <button type="button" className="btn btn-primary" onClick={() => {
            const times = settings.autopost.social.times;
            if (new Set(times).size !== times.length) {
              setMessage("Use a different minute for each social post.");
              return;
            }
            setMessage("");
            const payload = { ...settings, autopost: { ...settings.autopost, social: { enabled: settings.autopost.social.enabled, postsPerDay: settings.autopost.social.postsPerDay, times: settings.autopost.social.times } } };
            void api("/api/settings", "PUT", payload, { success: { title: "Settings saved", message: "Your settings are saved.", next: "The next blog runs on the day and time you chose. After it is published, choose the following week." } }).then((result) => {
              if (result.ok && isRecord(result.data) && isSettings(result.data.settings)) {
                const next = withAutopost(result.data.settings);
                setSettings(next);
                setBaseline(JSON.stringify(next));
                setSaved(true);
              }
            });
          }}>Save settings</button>
        </div> : null}
        <div className="row">
          <button className="btn btn-secondary" type="button" onClick={() => {
            void api("/api/settings/test-ai", "POST", undefined, { progress: "Testing the AI connection.", success: { title: "AI connection works", message: "The model answered.", next: "You can use AI drafts and fixes." } }).then(() => { if (admin) loadLogs(); });
          }}>Test AI connection</button>
          <button className="btn btn-secondary" type="button" onClick={() => {
            void api("/api/settings/test-github", "POST", undefined, { progress: "Testing the GitHub connection." }).then((result) => {
              const note = isRecord(result.data) && typeof result.data.message === "string" ? result.data.message : "The installation can create branches and pull requests.";
              if (result.ok) feedback.success({ title: "GitHub connection checked", message: note, next: "No branch was created." });
            });
          }}>Test GitHub connection</button>
        </div>
      </details>
      {admin ? <>
      <details id="activity" className="dash-card fold">
        <summary><h2>Activity</h2></summary>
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
      </details>
      <details className="dash-card fold">
        <summary><h2>Logs</h2></summary>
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
      </details>
      </> : null}
      </div>
    </div>
  );
}

function TimeSelect({ label, value, onChange, saved = false }: { label: string; value: string; onChange: (value: string) => void; saved?: boolean }) {
  const clock = clockParts(value);
  function update(next: Partial<ClockParts>) {
    onChange(toClock({ ...clock, ...next }));
  }
  return (
    <div className="field">
      <span className="label-row">{label}{saved ? <span className="saved-mark"><Check size={14} aria-hidden="true" /> Saved</span> : null}</span>
      <div className="time-pick">
        <select aria-label={`${label} hour`} value={clock.hour} onChange={(event) => update({ hour: event.target.value })}>
          {HOURS.map((hour) => <option key={hour} value={hour}>{hour}</option>)}
        </select>
        <select aria-label={`${label} minute`} value={clock.minute} onChange={(event) => update({ minute: event.target.value })}>
          {MINUTES.map((minute) => <option key={minute} value={minute}>{minute}</option>)}
        </select>
        <select aria-label={`${label} AM or PM`} value={clock.period} onChange={(event) => update({ period: event.target.value === "PM" ? "PM" : "AM" })}>
          <option value="AM">AM</option>
          <option value="PM">PM</option>
        </select>
      </div>
    </div>
  );
}

type ClockParts = { hour: string; minute: string; period: "AM" | "PM" };

function clockParts(value: string): ClockParts {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  const hourText = match?.[1];
  const minute = match?.[2];
  if (hourText === undefined || minute === undefined) return { hour: "8", minute: "00", period: "AM" };
  const hour24 = Number(hourText);
  return { hour: String(hour24 % 12 === 0 ? 12 : hour24 % 12), minute, period: hour24 >= 12 ? "PM" : "AM" };
}

function toClock(clock: ClockParts): string {
  const hour12 = Number(clock.hour) % 12;
  const hour24 = clock.period === "PM" ? hour12 + 12 : hour12;
  return `${String(hour24).padStart(2, "0")}:${clock.minute}`;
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

function resizeSocial(social: Settings["autopost"]["social"], count: number): Settings["autopost"]["social"] {
  const postsPerDay = Math.min(4, Math.max(1, count));
  const times = social.times.slice(0, postsPerDay);
  for (let index = times.length; index < postsPerDay; index += 1) {
    const candidate = SOCIAL_TIMES[index] ?? "12:00";
    times.push(times.includes(candidate) ? `${String(9 + index).padStart(2, "0")}:00` : candidate);
  }
  return { ...social, postsPerDay, times };
}

function withAutopost(value: Settings): Settings {
  const autopost = value.autopost ?? empty.autopost;
  const blog = { ...empty.autopost.blog, ...autopost.blog, on: autopost.blog?.on ?? null };
  return { ...value, autopost: { ...empty.autopost, ...autopost, blog, social: { ...empty.autopost.social, ...autopost.social } } };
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
