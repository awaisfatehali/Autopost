"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { api, errorMessage } from "../lib/api";
import { useFeedback } from "./feedback";
import { Button } from "./ui/button";

type Network = "facebook" | "instagram";

type Account = {
  pageName: string;
  igUserId: string | null;
  igUsername: string | null;
  status: "connected" | "needs_reconnect" | "off";
  igStatus: "connected" | "needs_reconnect" | null;
};

type Choice = { pageId: string; pageName: string; igUsername: string | null };

export function SocialConnect() {
  const feedback = useFeedback();
  const router = useRouter();
  const params = useSearchParams();
  const [account, setAccount] = useState<Account | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [message, setMessage] = useState("");
  const [linking, setLinking] = useState<Network | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const notice = params.get("connected") === "instagram" ? "Instagram is connected." : params.get("connected") === "1" ? "The Page is connected." : params.get("error") === "denied" ? "The connection was cancelled." : params.get("error") === "instagram" ? "That login did not include a professional Instagram account linked to a Page." : params.get("error") === "connect" ? "The account could not be connected. Try again." : "";

  useEffect(() => {
    let stop = false;
    void api("/api/social", "GET", undefined, { silent: true }).then((result) => {
      if (stop) return;
      const next = readConnection(result.data);
      if (result.ok && next !== null) {
        setAccount(next.account);
        setChoices(next.choices);
        setMessage("");
        return;
      }
      setMessage(errorMessage(result.data, "Social connections could not be loaded."));
    });
    return () => {
      stop = true;
    };
  }, [tick]);

  function connect(network: Network) {
    setLinking(network);
    void api(`/api/social/${network}/start`, "GET", undefined, { silent: true }).then((result) => {
      setLinking(null);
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
    void api("/api/social/account/choose", "POST", { pageId }, { success: { title: "Account connected", message: "Posts can go to this account.", next: "Research a post on Social, or turn on Social autopost in Settings." } }).then((result) => {
      setBusy(false);
      if (result.ok) {
        router.replace("/profile#social");
        setTick((value) => value + 1);
      }
    });
  }

  function disconnect(network: Network) {
    const instagram = network === "instagram";
    void feedback.confirm({
      title: instagram ? "Disconnect Instagram?" : "Disconnect this Page?",
      message: "Scheduled posts for this account that have not been published will stop.",
      next: "You can connect it again later.",
      confirmLabel: "Disconnect",
      cancelLabel: "Keep connected",
      destructive: true,
    }).then((yes) => {
      if (!yes) return;
      void api("/api/social/account/disconnect", "POST", { network }, { success: { title: instagram ? "Instagram disconnected" : "Page disconnected", message: instagram ? "Instagram is disconnected." : "The Page is disconnected.", next: "Connect it again when you want to post." } }).then((result) => {
        if (result.ok) {
          router.replace("/profile#social");
          setTick((value) => value + 1);
        }
      });
    });
  }

  return (
    <div className="stack">
      {notice.length > 0 ? <p>{notice}</p> : null}
      {message.length > 0 ? <p>{message}</p> : null}
      {account?.status === "needs_reconnect" ? <p>The Facebook connection expired. Connect the Page again. Scheduled Facebook posts stay paused until then.</p> : null}
      {account?.igStatus === "needs_reconnect" ? <p>The Instagram connection expired. Connect Instagram again. Scheduled Instagram posts stay paused until then.</p> : null}
      <div className="row">
        <FacebookMark />
        <span>{account?.status === "connected" ? account.pageName : "Facebook"}</span>
        {account?.status === "connected" ? (
          <Button type="button" variant="secondary" onClick={() => disconnect("facebook")}>Disconnect</Button>
        ) : (
          <Button type="button" onClick={() => connect("facebook")} loading={linking === "facebook"}>Connect</Button>
        )}
      </div>
      <div className="row">
        <InstagramMark />
        <span>{account?.igStatus === "connected" && account.igUsername ? `@${account.igUsername}` : "Instagram"}</span>
        {account?.igStatus === "connected" ? (
          <Button type="button" variant="secondary" onClick={() => disconnect("instagram")}>Disconnect</Button>
        ) : (
          <Button type="button" onClick={() => connect("instagram")} loading={linking === "instagram"}>Connect</Button>
        )}
      </div>
      <p className="quiet">Instagram uses the same Meta app as Facebook. The Instagram account has to be a professional account linked to the Page.</p>
      {choices.length > 0 ? (
        <div className="stack">
          <p>Choose the Page that should publish.</p>
          {choices.map((choice) => (
            <Button key={choice.pageId} type="button" variant="secondary" onClick={() => choose(choice.pageId)} loading={busy}>
              {choice.pageName}{choice.igUsername ? ` · @${choice.igUsername}` : ""}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function readConnection(data: unknown): { account: Account | null; choices: Choice[] } | null {
  if (typeof data !== "object" || data === null) return null;
  const row = data as Record<string, unknown>;
  return {
    account: readAccount(row.account),
    choices: Array.isArray(row.choices) ? row.choices.flatMap(readChoice) : [],
  };
}

function readAccount(value: unknown): Account | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  const status = row.status === "connected" || row.status === "needs_reconnect" ? row.status : "off";
  const igStatus = row.igStatus === "connected" || row.igStatus === "needs_reconnect" ? row.igStatus : null;
  if (typeof row.pageName !== "string" && igStatus === null && status === "off") return null;
  return {
    pageName: typeof row.pageName === "string" ? row.pageName : "",
    igUserId: typeof row.igUserId === "string" ? row.igUserId : null,
    igUsername: typeof row.igUsername === "string" ? row.igUsername : null,
    status,
    igStatus,
  };
}

function readChoice(value: unknown): Choice[] {
  if (typeof value !== "object" || value === null) return [];
  const row = value as Record<string, unknown>;
  if (typeof row.pageId !== "string" || typeof row.pageName !== "string") return [];
  return [{ pageId: row.pageId, pageName: row.pageName, igUsername: typeof row.igUsername === "string" ? row.igUsername : null }];
}

function readUrl(data: unknown): string | null {
  if (typeof data !== "object" || data === null || !("url" in data) || typeof data.url !== "string") return null;
  return data.url.startsWith("https://www.facebook.com/") ? data.url : null;
}

function FacebookMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
      <rect width="24" height="24" rx="6" fill="#1877F2" />
      <path fill="#fff" d="M15.6 12.4h-2v6.6h-2.7v-6.6H9.2v-2.3h1.7V8.8c0-1.7 1-2.6 2.6-2.6.8 0 1.5.1 1.5.1v1.8h-.9c-.8 0-1 .4-1 1v1.3h2.2l-.3 2.3z" />
    </svg>
  );
}

function InstagramMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
      <defs>
        <radialGradient id="instagram-mark" cx="30%" cy="110%" r="120%">
          <stop offset="0%" stopColor="#feda75" />
          <stop offset="30%" stopColor="#fa7e1e" />
          <stop offset="55%" stopColor="#d62976" />
          <stop offset="80%" stopColor="#962fbf" />
          <stop offset="100%" stopColor="#4f5bd5" />
        </radialGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#instagram-mark)" />
      <rect x="6.2" y="6.2" width="11.6" height="11.6" rx="3.4" fill="none" stroke="#fff" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="2.5" fill="none" stroke="#fff" strokeWidth="1.6" />
      <circle cx="16.15" cy="7.85" r="0.85" fill="#fff" />
    </svg>
  );
}
