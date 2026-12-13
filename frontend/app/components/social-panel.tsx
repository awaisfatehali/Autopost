"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { api, errorMessage } from "../lib/api";
import { dueKey, usePublishDue } from "../lib/publish-due";
import { socialWaits } from "../lib/schedule-clock";
import { Button } from "./ui/button";

type Network = "facebook" | "instagram";
type Status = "ready" | "scheduled" | "publishing" | "posted" | "failed";

type Account = {
  pageId: string;
  pageName: string;
  igUserId: string | null;
  igUsername: string | null;
  status: "connected" | "needs_reconnect" | "off";
  igStatus: "connected" | "needs_reconnect" | null;
};

type Post = {
  postId: string;
  networks: Network[];
  source: "autopost" | "custom";
  topic: string;
  caption: string;
  imageId: string | null;
  status: Status;
  scheduledFor: string | null;
  slot: string | null;
  failure: string | null;
  createdAt: string;
};

type Home = { account: Account | null; posts: Post[]; publicHost: boolean; timezone: string };

type SocialTimes = { enabled: boolean; postsPerDay: number; times: string[]; starts: string[] };

const SOCIAL_TIMES = ["09:00", "12:00", "15:00", "18:00"];
const HOURS = Array.from({ length: 12 }, (_, index) => String(index + 1));
const MINUTES = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, "0"));

export function SocialPanel() {
  const [home, setHome] = useState<Home | null>(null);
  const [message, setMessage] = useState("");
  const [topic, setTopic] = useState("");
  const [facebook, setFacebook] = useState(true);
  const [instagram, setInstagram] = useState(true);
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tick, setTick] = useState(0);
  const [settingsBody, setSettingsBody] = useState<Record<string, unknown> | null>(null);
  const [schedule, setSchedule] = useState<SocialTimes | null>(null);
  const [scheduleSaved, setScheduleSaved] = useState(true);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let stop = false;
    const load = () => {
      void api("/api/social", "GET", undefined, { silent: true }).then((result) => {
        if (stop) return;
        const next = readHome(result.data);
        if (result.ok && next !== null) {
          setHome(next);
          setMessage("");
          return;
        }
        setMessage(errorMessage(result.data, "Social posts could not be loaded."));
      });
    };
    load();
    const timer = window.setInterval(load, 8000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [tick]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    void api("/api/settings", "GET", undefined, { silent: true }).then((result) => {
      const next = readSettings(result.data);
      if (!result.ok || next === null) return;
      setSettingsBody(next.body);
      setSchedule(next.social);
      setScheduleSaved(true);
    });
  }, []);

  const account = home?.account ?? null;
  const facebookReady = account?.status === "connected";
  const instagramReady = account?.igStatus === "connected";
  const connected = facebookReady || instagramReady;
  const authorization = home?.posts.find((post) => post.failure?.includes("Page Publishing Authorization"));
  const preview = home?.posts.find((post) => post.status === "ready" && post.source === "custom") ?? null;
  const takenSlots = new Set((home?.posts ?? []).flatMap((post) => post.slot === null ? [] : [post.slot]));
  const scheduleLines = schedule?.enabled === true ? socialWaits(schedule.times, schedule.starts, scheduleZone(settingsBody, home?.timezone), now, scheduleSaved, takenSlots) : [];
  usePublishDue(scheduleSaved && schedule?.enabled === true, dueKey(scheduleLines));

  function updateSchedule(next: SocialTimes) {
    setSchedule(next);
    setScheduleSaved(false);
  }

  function saveSchedule() {
    if (settingsBody === null || schedule === null) return;
    if (new Set(schedule.times).size !== schedule.times.length) {
      setMessage("Use a different minute for each social post.");
      return;
    }
    const autopost = isRecord(settingsBody.autopost) ? settingsBody.autopost : {};
    const body = { ...settingsBody, autopost: { ...autopost, social: { enabled: schedule.enabled, postsPerDay: schedule.postsPerDay, times: schedule.times } } };
    setSaving(true);
    void api("/api/settings", "PUT", body, { success: { title: "Schedule saved", message: "Social posts will follow these times.", next: "Turn Social autopost off to stop the next posts." } }).then((result) => {
      setSaving(false);
      if (!result.ok) {
        setMessage(errorMessage(result.data, "The schedule could not be saved."));
        return;
      }
      const next = readSettings(result.data);
      if (next !== null) {
        setSettingsBody(next.body);
        setSchedule(next.social);
      }
      setScheduleSaved(true);
      setMessage("");
    });
  }

  function research() {
    const networks = [facebook && facebookReady ? "facebook" : "", instagram && instagramReady ? "instagram" : ""].filter((item) => item.length > 0);
    if (networks.length === 0) {
      setMessage(connected ? "Choose Facebook, Instagram, or both." : "Connect Facebook or Instagram from the Profile first.");
      return;
    }
    setBusy(true);
    setMessage("");
    void api("/api/social/posts", "POST", { topic, networks }, { timeoutMs: 110_000, progress: "Researching the post.", success: { title: "Post is ready", message: "Review the caption and image.", next: "Post it now or choose a time." } }).then((result) => {
      setBusy(false);
      if (!result.ok) setMessage(errorMessage(result.data, "The post could not be researched."));
      else setTick((value) => value + 1);
    });
  }

  function publish(mode: "now" | "later") {
    if (preview === null) return;
    if (mode === "later" && when.length < 16) {
      setMessage("Choose a time that has not passed.");
      return;
    }
    setBusy(true);
    void api("/api/social/posts/publish", "POST", mode === "now" ? { postId: preview.postId, when: "now" } : { postId: preview.postId, when: "later", at: when }, {
      timeoutMs: 110_000,
      progress: mode === "now" ? "Publishing the post." : "Scheduling the post.",
      success: mode === "now"
        ? { title: "Post sent", message: "The post was sent to the connected accounts.", next: "The history shows posted or failed." }
        : { title: "Post scheduled", message: "The post stays here until the chosen time.", next: "The worker publishes it then. Nothing is queued at Meta before that." },
    }).then((result) => {
      setBusy(false);
      if (result.ok) setTick((value) => value + 1);
    });
  }

  return (
    <div className="stack">
      <section className="dash-card">
        <h1>Social</h1>
        <p className="quiet">Research comes first. Each post is a short caption and a matching image for Facebook and Instagram.</p>
        {message.length > 0 ? <p>{message}</p> : null}
        {home !== null && !connected ? <p>{account?.status === "needs_reconnect" ? "The Facebook connection expired. " : null}Please connect socials from the <Link href="/profile#social">Profile</Link>.</p> : null}
        {authorization ? <p>{authorization.failure}</p> : null}
        {home?.publicHost === false ? <p className="quiet">Meta can fetch the image when this workspace has a public https address.</p> : null}
      </section>
      <section className="dash-card">
        <h2>Scheduler</h2>
        <p className="quiet">When this is on, a short post is researched and published at each time. When the time arrives, the open page publishes it. Turn it off and the next posts stop. Times use {home?.timezone || "the Settings time zone"}.</p>
        {schedule === null ? <p className="quiet">Loading the schedule…</p> : (
          <>
            <label className="label-row">
              <input type="checkbox" checked={schedule.enabled} onChange={(event) => updateSchedule({ ...schedule, enabled: event.target.checked })} />
              <span>Social autopost</span>
            </label>
            <label>
              Posts a day
              <select value={String(schedule.postsPerDay)} onChange={(event) => updateSchedule(resizeSocial(schedule, Number(event.target.value)))}>
                {[1, 2, 3, 4].map((count) => <option key={count} value={count}>{count}</option>)}
              </select>
            </label>
            <div className="grid-2">
              {schedule.times.map((time, index) => (
                <TimeSelect key={index} label={`Post ${index + 1} time`} value={time} onChange={(value) => {
                  const times = schedule.times.map((item, itemIndex) => itemIndex === index ? value : item);
                  updateSchedule({ ...schedule, times });
                }} />
              ))}
            </div>
            {schedule.enabled ? (
              <div className="stack">
                {scheduleLines.map((line, index) => <p key={index} className="quiet">{line}</p>)}
              </div>
            ) : null}
            {scheduleSaved ? null : (
              <div className="save-bar">
                <span>Unsaved changes</span>
                <Button type="button" onClick={saveSchedule} loading={saving}>Save schedule</Button>
              </div>
            )}
          </>
        )}
      </section>
      <section className="dash-card">
        <h2>Custom post</h2>
          <label>
            Topic
            <input value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Leave blank to research from the client profile" />
          </label>
          <label className="label-row">
            <input type="checkbox" checked={facebook && facebookReady} onChange={(event) => setFacebook(event.target.checked)} disabled={!facebookReady} />
            <span>Facebook</span>
          </label>
          <label className="label-row">
            <input type="checkbox" checked={instagram && instagramReady} onChange={(event) => setInstagram(event.target.checked)} disabled={!instagramReady} />
            <span>Instagram</span>
          </label>
          <Button type="button" onClick={research} loading={busy}>Research a post</Button>
          {preview !== null ? (
            <div className="stack">
              <PostImage imageId={preview.imageId} caption={preview.caption} />
              <p>{preview.caption}</p>
              <div className="row">
                <Button type="button" onClick={() => publish("now")} loading={busy}>Post now</Button>
                <input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />
                <Button type="button" variant="secondary" onClick={() => publish("later")} loading={busy}>Schedule</Button>
              </div>
              <p className="quiet">The time is in {home?.timezone ?? "the Settings time zone"}. The post stays scheduled here until then, and the worker publishes Facebook and Instagram together.</p>
            </div>
          ) : null}
        </section>
      <section className="dash-card">
        <h2>History</h2>
        {home === null ? <p className="quiet">Loading posts…</p> : null}
        {home !== null && home.posts.filter((post) => post.status !== "ready").length === 0 ? <p className="quiet">No posts yet.</p> : null}
        <div className="stack">
          {home?.posts.filter((post) => post.status !== "ready").map((post) => (
            <article key={post.postId} className="stack">
              <p><strong>{label(post.status)}</strong> · {post.networks.join(", ")} · {post.source === "autopost" ? "Autopost" : "Custom"}</p>
              <PostImage imageId={post.imageId} caption={post.caption} />
              {post.caption.length > 0 ? <p>{post.caption}</p> : null}
              {post.failure ? <p>{post.failure}</p> : null}
              {post.status === "scheduled" && post.scheduledFor ? <p className="quiet">Scheduled for {new Date(post.scheduledFor).toLocaleString()}</p> : null}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function PostImage({ imageId, caption }: { imageId: string | null; caption: string }) {
  if (imageId === null) return null;
  return <img className="post-preview" src={`/api/social/media/${imageId}`} alt={caption.length > 0 ? caption : "Post image"} />;
}

function label(status: Status): string {
  if (status === "scheduled") return "Scheduled";
  if (status === "publishing") return "Publishing";
  if (status === "posted") return "Posted";
  if (status === "failed") return "Failed";
  return "Ready";
}

function readHome(data: unknown): Home | null {
  if (typeof data !== "object" || data === null || !("posts" in data) || !Array.isArray(data.posts)) return null;
  const row = data as Record<string, unknown>;
  const posts: unknown[] = data.posts;
  return {
    account: readAccount(row.account),
    posts: posts.flatMap((item) => {
      const post = readPost(item);
      return post === null ? [] : [post];
    }),
    publicHost: row.publicHost === true,
    timezone: typeof row.timezone === "string" ? row.timezone : "",
  };
}

function readAccount(value: unknown): Account | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  const status = row.status === "connected" || row.status === "needs_reconnect" ? row.status : "off";
  const igStatus = row.igStatus === "connected" || row.igStatus === "needs_reconnect" ? row.igStatus : null;
  if (status === "off" && igStatus === null) return null;
  return { pageId: typeof row.pageId === "string" ? row.pageId : "", pageName: typeof row.pageName === "string" ? row.pageName : "", igUserId: typeof row.igUserId === "string" ? row.igUserId : null, igUsername: typeof row.igUsername === "string" ? row.igUsername : null, status, igStatus };
}

function readPost(value: unknown): Post | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.postId !== "string" || typeof row.status !== "string" || !Array.isArray(row.networks)) return null;
  const status = row.status;
  if (status !== "ready" && status !== "scheduled" && status !== "publishing" && status !== "posted" && status !== "failed") return null;
  return {
    postId: row.postId,
    networks: row.networks.filter((item): item is Network => item === "facebook" || item === "instagram"),
    source: row.source === "autopost" ? "autopost" : "custom",
    topic: typeof row.topic === "string" ? row.topic : "",
    caption: typeof row.caption === "string" ? row.caption : "",
    imageId: typeof row.imageId === "string" ? row.imageId : null,
    status,
    scheduledFor: typeof row.scheduledFor === "string" ? row.scheduledFor : null,
    slot: typeof row.slot === "string" ? row.slot : null,
    failure: typeof row.failure === "string" ? row.failure : null,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
  };
}

function readSettings(data: unknown): { body: Record<string, unknown>; social: SocialTimes } | null {
  if (!isRecord(data) || !isRecord(data.settings) || !isRecord(data.settings.autopost)) return null;
  const social = isRecord(data.settings.autopost.social) ? data.settings.autopost.social : null;
  if (social === null || typeof social.enabled !== "boolean" || typeof social.postsPerDay !== "number" || !Array.isArray(social.times)) return null;
  const times = social.times.filter((item): item is string => typeof item === "string");
  const starts = Array.isArray(social.starts) ? social.starts.filter((item): item is string => typeof item === "string") : [];
  return { body: data.settings, social: { enabled: social.enabled, postsPerDay: social.postsPerDay, times, starts } };
}

function resizeSocial(social: SocialTimes, count: number): SocialTimes {
  const postsPerDay = Math.min(4, Math.max(1, count));
  const times = social.times.slice(0, postsPerDay);
  for (let index = times.length; index < postsPerDay; index += 1) {
    const candidate = SOCIAL_TIMES[index] ?? "12:00";
    times.push(times.includes(candidate) ? `${String(9 + index).padStart(2, "0")}:00` : candidate);
  }
  return { ...social, postsPerDay, times };
}

function TimeSelect({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const clock = clockParts(value);
  function update(next: Partial<ClockParts>) {
    onChange(toClock({ ...clock, ...next }));
  }
  return (
    <div className="field">
      <span className="label-row">{label}</span>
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
  if (hourText === undefined || minute === undefined) return { hour: "12", minute: "00", period: "PM" };
  const hour24 = Number(hourText);
  return { hour: String(hour24 % 12 === 0 ? 12 : hour24 % 12), minute, period: hour24 >= 12 ? "PM" : "AM" };
}

function toClock(clock: ClockParts): string {
  const hour12 = Number(clock.hour) % 12;
  const hour24 = clock.period === "PM" ? hour12 + 12 : hour12;
  return `${String(hour24).padStart(2, "0")}:${clock.minute}`;
}

function scheduleZone(settings: Record<string, unknown> | null, fallback: string | undefined): string {
  const autopost = settings !== null && isRecord(settings.autopost) ? settings.autopost : null;
  if (autopost !== null && typeof autopost.timezone === "string" && autopost.timezone.length > 0) {
    return autopost.timezone;
  }
  return fallback && fallback.length > 0 ? fallback : "Asia/Karachi";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
