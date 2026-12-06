"use client";

import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { api, errorMessage } from "../lib/api";
import { useFeedback } from "./feedback";
import { Button } from "./ui/button";

type Network = "facebook" | "instagram";
type Status = "ready" | "scheduled" | "publishing" | "posted" | "failed";

type Account = {
  pageId: string;
  pageName: string;
  igUserId: string | null;
  igUsername: string | null;
  status: "connected" | "needs_reconnect";
};

type Choice = { pageId: string; pageName: string; igUsername: string | null };

type Post = {
  postId: string;
  networks: Network[];
  source: "autopost" | "custom";
  topic: string;
  caption: string;
  imageId: string | null;
  status: Status;
  scheduledFor: string | null;
  failure: string | null;
  createdAt: string;
};

type Home = { account: Account | null; choices: Choice[]; posts: Post[]; publicHost: boolean; timezone: string };

export function SocialPanel() {
  const feedback = useFeedback();
  const router = useRouter();
  const params = useSearchParams();
  const [home, setHome] = useState<Home | null>(null);
  const [message, setMessage] = useState("");
  const [topic, setTopic] = useState("");
  const [facebook, setFacebook] = useState(true);
  const [instagram, setInstagram] = useState(true);
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const notice = params.get("connected") === "1" ? "The Page is connected." : params.get("error") === "denied" ? "The Facebook connection was cancelled." : params.get("error") === "connect" ? "The Page could not be connected. Try again." : "";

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

  const account = home?.account ?? null;
  const connected = account?.status === "connected";
  const authorization = home?.posts.find((post) => post.failure?.includes("Page Publishing Authorization"));
  const preview = home?.posts.find((post) => post.status === "ready" && post.source === "custom") ?? null;

  function connect() {
    setBusy(true);
    void api("/api/social/facebook/start", "GET", undefined, { silent: true }).then((result) => {
      setBusy(false);
      const url = readUrl(result.data);
      if (!result.ok || url === null) {
        setMessage(errorMessage(result.data, "The Page could not be connected."));
        return;
      }
      window.location.assign(url);
    });
  }

  function choose(pageId: string) {
    setBusy(true);
    void api("/api/social/account/choose", "POST", { pageId }, { success: { title: "Page connected", message: "Posts can go to this Page.", next: "Research a post, or turn on Social autopost in Settings." } }).then((result) => {
      setBusy(false);
      if (result.ok) {
        router.replace("/social");
        setTick((value) => value + 1);
      }
    });
  }

  function disconnect() {
    void feedback.confirm({
      title: "Disconnect this Page?",
      message: "Scheduled posts that have not been published will stop.",
      next: "You can connect a Page again later.",
      confirmLabel: "Disconnect",
      cancelLabel: "Keep connected",
      destructive: true,
    }).then((yes) => {
      if (!yes) return;
      void api("/api/social/account/disconnect", "POST", {}, { success: { title: "Page disconnected", message: "The Page is disconnected.", next: "Connect it again when you want to post." } }).then((result) => {
        if (result.ok) {
          router.replace("/social");
          setTick((value) => value + 1);
        }
      });
    });
  }

  function research() {
    const networks = [facebook ? "facebook" : "", instagram ? "instagram" : ""].filter((item) => item.length > 0);
    if (networks.length === 0) {
      setMessage("Choose Facebook, Instagram, or both.");
      return;
    }
    setBusy(true);
    setMessage("");
    void api("/api/social/posts", "POST", { topic, networks }, { timeoutMs: 55_000, progress: "Researching the post.", success: { title: "Post is ready", message: "Review the caption and image.", next: "Post it now or choose a time." }     }).then((result) => {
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
      timeoutMs: 55_000,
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
        {notice.length > 0 ? <p>{notice}</p> : null}
        {message.length > 0 ? <p>{message}</p> : null}
        {account?.status === "needs_reconnect" ? <p>The Facebook connection expired. Connect the Page again. Scheduled posts stay paused until then.</p> : null}
        {authorization ? <p>{authorization.failure}</p> : null}
        {home?.publicHost === false ? <p className="quiet">Meta can fetch the image when this workspace has a public https address.</p> : null}
        {account === null ? <Button type="button" onClick={connect} loading={busy}>Connect Facebook Page</Button> : (
          <div className="stack">
            <p>{account.pageName}{account.igUsername ? ` · Instagram @${account.igUsername}` : " · Instagram is not linked to this Page"}</p>
            <div className="row">
              {account.status === "needs_reconnect" ? <Button type="button" onClick={connect} loading={busy}>Connect again</Button> : null}
              <Button type="button" variant="secondary" onClick={disconnect}>Disconnect</Button>
            </div>
          </div>
        )}
        {(home?.choices.length ?? 0) > 0 ? (
          <div className="stack">
            <p>Choose the Page that should publish.</p>
            {home?.choices.map((choice) => (
              <Button key={choice.pageId} type="button" variant="secondary" onClick={() => choose(choice.pageId)} loading={busy}>
                {choice.pageName}{choice.igUsername ? ` · @${choice.igUsername}` : ""}
              </Button>
            ))}
          </div>
        ) : null}
      </section>
      {connected ? (
        <section className="dash-card">
          <h2>Custom post</h2>
          <label>
            Topic
            <input value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Leave blank to research from the client profile" />
          </label>
          <label className="label-row">
            <input type="checkbox" checked={facebook} onChange={(event) => setFacebook(event.target.checked)} />
            <span>Facebook</span>
          </label>
          <label className="label-row">
            <input type="checkbox" checked={instagram} onChange={(event) => setInstagram(event.target.checked)} disabled={account?.igUserId === null} />
            <span>Instagram</span>
          </label>
          <Button type="button" onClick={research} loading={busy}>Research a post</Button>
          {preview !== null ? (
            <div className="stack">
              {preview.imageId !== null ? <Image src={`/api/social/media/${preview.imageId}`} alt={preview.caption} width={270} height={338} unoptimized /> : null}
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
      ) : null}
      <section className="dash-card">
        <h2>History</h2>
        {home === null ? <p className="quiet">Loading posts…</p> : null}
        {home !== null && home.posts.filter((post) => post.status !== "ready").length === 0 ? <p className="quiet">No posts yet.</p> : null}
        <div className="stack">
          {home?.posts.filter((post) => post.status !== "ready").map((post) => (
            <article key={post.postId} className="stack">
              <p><strong>{label(post.status)}</strong> · {post.networks.join(", ")} · {post.source === "autopost" ? "Autopost" : "Custom"}</p>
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
    choices: Array.isArray(row.choices) ? row.choices.flatMap(readChoice) : [],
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
  if (typeof row.pageId !== "string" || typeof row.pageName !== "string" || (row.status !== "connected" && row.status !== "needs_reconnect")) return null;
  return { pageId: row.pageId, pageName: row.pageName, igUserId: typeof row.igUserId === "string" ? row.igUserId : null, igUsername: typeof row.igUsername === "string" ? row.igUsername : null, status: row.status };
}

function readChoice(value: unknown): Choice[] {
  if (typeof value !== "object" || value === null) return [];
  const row = value as Record<string, unknown>;
  if (typeof row.pageId !== "string" || typeof row.pageName !== "string") return [];
  return [{ pageId: row.pageId, pageName: row.pageName, igUsername: typeof row.igUsername === "string" ? row.igUsername : null }];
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
    failure: typeof row.failure === "string" ? row.failure : null,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
  };
}

function readUrl(data: unknown): string | null {
  if (typeof data !== "object" || data === null || !("url" in data) || typeof data.url !== "string") return null;
  return data.url.startsWith("https://www.facebook.com/") ? data.url : null;
}
