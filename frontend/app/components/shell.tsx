"use client";

import { Building2, FilePlus2, Menu, PenLine, ScanSearch, Settings, Share2, Wrench } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { APP_NAME } from "../config";
import { useFeedback } from "./feedback";
import { api } from "../lib/api";
import { StatusChip } from "./ui/status";

const items = [
  { href: "/", label: "Overview", icon: ScanSearch, primary: true },
  { href: "/crawl", label: "Crawl and audit", short: "Audit", icon: ScanSearch, primary: true },
  { href: "/fixes", label: "Fixes", icon: Wrench, primary: true },
  { href: "/blog", label: "Blog", icon: PenLine },
  { href: "/new-pages", label: "New pages", icon: FilePlus2 },
  { href: "/social", label: "Social", icon: Share2, soon: true },
  { href: "/profile", label: "Client profile", icon: Building2 },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function Shell({ email, children }: { email: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [openPath, setOpenPath] = useState(pathname);
  const [narrow, setNarrow] = useState(false);
  const [site, setSite] = useState("No site saved");
  const feedback = useFeedback();
  if (pathname !== openPath) {
    setOpenPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    void api("/api/profile", "GET").then((result) => {
      const host = siteHost(result.data);
      if (host !== null) setSite(host);
    });
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 759px)");
    const apply = () => setNarrow(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function signOut() {
    void feedback.confirm({ title: "Sign out?", message: "You will leave the workspace.", next: "Sign in again to continue.", confirmLabel: "Sign out", cancelLabel: "Stay signed in", destructive: true }).then((yes) => {
      if (!yes) return;
      void api("/api/auth/logout", "POST", undefined, { success: { title: "Signed out", message: "You are signed out.", next: "Sign in again when you want to continue." } }).then((result) => {
        if (!result.ok) return;
        router.push("/login");
        router.refresh();
      });
    });
  }

  const primary = items.filter((item) => "primary" in item && item.primary);

  return (
    <div className="shell">
      <a className="skip-link" href="#content">Skip to content</a>
      <button type="button" className={open ? "scrim is-open" : "scrim"} aria-label="Close menu" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
      <aside className={open ? "sidebar is-open" : "sidebar"} inert={narrow && !open ? true : undefined}>
        <div className="brand">
          <p className="brand-name">{APP_NAME}</p>
          <p className="brand-site">{site}</p>
        </div>
        <nav className="nav-group" aria-label="Workspace">
          <p className="nav-label">Work</p>
          {items.slice(0, 6).map((item) => (
            <NavLink key={item.href} item={item} current={pathname === item.href} onNavigate={() => setOpen(false)} />
          ))}
          <p className="nav-label">Account</p>
          {items.slice(6).map((item) => (
            <NavLink key={item.href} item={item} current={pathname === item.href} onNavigate={() => setOpen(false)} />
          ))}
        </nav>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <button type="button" className="menu-button btn btn-secondary" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            <Menu aria-hidden="true" size={16} />
            Menu
          </button>
          <p className="topbar-site">{site}</p>
          <span className="caption">Signed in as {email}</span>
          <button type="button" className="btn btn-quiet" onClick={signOut}>Sign out</button>
        </header>
        <main id="content" className="main">{children}</main>
        <nav className="bottom-nav" aria-label="Primary">
          {primary.map((item) => {
            const Icon = item.icon;
            const current = pathname === item.href;
            const label = "short" in item && item.short ? item.short : item.label;
            return (
              <Link key={item.href} href={item.href} aria-current={current ? "page" : undefined}>
                <Icon aria-hidden="true" size={16} />
                {label}
              </Link>
            );
          })}
          <button type="button" aria-expanded={open} onClick={() => setOpen(true)}>
            <Menu aria-hidden="true" size={16} />
            More
          </button>
        </nav>
      </div>
    </div>
  );
}

function NavLink({
  item,
  current,
  onNavigate,
}: {
  item: (typeof items)[number];
  current: boolean;
  onNavigate: () => void;
}) {
  const Icon = item.icon;
  const soon = "soon" in item && item.soon;
  return (
    <Link href={item.href} className={soon ? "nav-link is-soon" : "nav-link"} aria-current={current ? "page" : undefined} onClick={onNavigate}>
      <Icon aria-hidden="true" size={16} />
      <span>{item.label}</span>
      {soon ? <StatusChip tone="unknown">Coming soon</StatusChip> : null}
    </Link>
  );
}

function siteHost(data: unknown): string | null {
  if (typeof data !== "object" || data === null || !("profile" in data)) return null;
  const profile = data.profile;
  if (typeof profile !== "object" || profile === null || !("siteUrl" in profile) || typeof profile.siteUrl !== "string") return null;
  const siteUrl = profile.siteUrl.trim();
  if (siteUrl.length === 0) return null;
  try {
    return new URL(siteUrl).host;
  } catch {
    return siteUrl;
  }
}
