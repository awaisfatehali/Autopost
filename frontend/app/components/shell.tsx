"use client";

import { Building2, ChevronLeft, FilePlus2, Menu, PenLine, ScanSearch, Settings, Share2, Wrench } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { APP_NAME } from "../config";
import { useFeedback } from "./feedback";
import { api } from "../lib/api";
import { RepoScanButton } from "./repo-scan-button";
import { RoleProvider, type WorkspaceRole } from "./role";
import { SiteFooter } from "./site-footer";
import { ThemeToggle } from "./theme";
import { Menu as AccountMenu } from "./ui/overlay";
import { StatusChip } from "./ui/status";

const SIDEBAR_KEY = "client-seo-sidebar";

const items = [
  { href: "/", label: "Overview", icon: ScanSearch, group: "Work", primary: true },
  { href: "/crawl", label: "Crawl and audit", short: "Audit", icon: ScanSearch, group: "Work", primary: true },
  { href: "/fixes", label: "Fixes", icon: Wrench, group: "Work", primary: true },
  { href: "/blog", label: "Blog", icon: PenLine, group: "Work" },
  { href: "/new-pages", label: "New pages", icon: FilePlus2, group: "Work" },
  { href: "/social", label: "Social", icon: Share2, group: "Work" },
  { href: "/profile", label: "Client profile", icon: Building2, group: "Account" },
  { href: "/settings", label: "Settings", icon: Settings, group: "Account" },
] as const;

const titles: Record<string, string> = {
  "/": "Overview",
  "/crawl": "Crawl and audit",
  "/fixes": "Fixes",
  "/blog": "Blog",
  "/blog/write": "Write article",
  "/new-pages": "New pages",
  "/social": "Social",
  "/profile": "Client profile",
  "/settings": "Settings",
  "/email": "Weekly email",
  "/report": "Report",
  "/design": "Design preview",
};

function subscribeSidebar(onChange: () => void): () => void {
  window.addEventListener("client-seo-sidebar", onChange);
  return () => window.removeEventListener("client-seo-sidebar", onChange);
}

function sidebarCollapsed(): boolean {
  return localStorage.getItem(SIDEBAR_KEY) !== "open";
}

export function Shell({ email, role, children }: { email: string; role: WorkspaceRole; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [openPath, setOpenPath] = useState(pathname);
  const [narrow, setNarrow] = useState(false);
  const [site, setSite] = useState("No site saved");
  const collapsed = useSyncExternalStore(subscribeSidebar, sidebarCollapsed, () => true);
  const feedback = useFeedback();
  const menuRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const title = titles[pathname] ?? "Workspace";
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
    const media = window.matchMedia("(max-width: 899px)");
    const apply = () => setNarrow(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (!open || !narrow) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const aside = document.getElementById("workspace-nav");
    const items = aside === null ? [] : Array.from(aside.querySelectorAll<HTMLElement>("a, button"));
    items[0]?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    const returnFocus = openerRef.current ?? menuRef.current;
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
      returnFocus?.focus();
    };
  }, [open, narrow]);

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

  function toggleCollapsed() {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? "open" : "collapsed");
    window.dispatchEvent(new Event("client-seo-sidebar"));
  }

  const rail = !narrow && collapsed;
  const primary = items.filter((item) => "primary" in item && item.primary);

  return (
    <div className={rail ? "ops is-rail" : "ops"}>
      <a className="skip-link" href="#content">Skip to content</a>
      <button type="button" className={open ? "ops-scrim is-open" : "ops-scrim"} aria-label="Close menu" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
      <aside id="workspace-nav" className={open ? "ops-side is-open" : "ops-side"} inert={narrow && !open ? true : undefined}>
        <div className="ops-brand">
          <span className="ops-mark" aria-hidden="true">A</span>
          <div className="ops-brand-copy">
            <p className="ops-brand-name">{APP_NAME}</p>
            <p className="ops-brand-site">{site}</p>
          </div>
          <button type="button" className="btn btn-quiet btn-sm ops-icon-btn" aria-pressed={collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={toggleCollapsed}>
            <ChevronLeft className={collapsed ? "ops-chev is-out" : "ops-chev"} aria-hidden="true" size={16} />
          </button>
        </div>
        <nav className="ops-nav" aria-label="Workspace">
          {(["Work", "Account"] as const).map((group) => (
            <div key={group} className="ops-group">
              <p className="ops-kicker">{group}</p>
              {items.filter((item) => item.group === group).map((item) => (
                <NavLink key={item.href} item={item} current={item.href === "/blog" ? pathname === "/blog" || pathname.startsWith("/blog/") : pathname === item.href} rail={rail} onNavigate={() => setOpen(false)} />
              ))}
            </div>
          ))}
        </nav>
        <div className="ops-user">
          <span className="ops-avatar" aria-hidden="true">{email.slice(0, 1).toUpperCase()}</span>
          <div className="ops-user-copy">
            <p className="ops-user-mail">{email}</p>
            <button type="button" className="btn btn-quiet btn-sm" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </aside>
      <div className="ops-workspace">
        <header className="ops-top">
          <button ref={menuRef} type="button" className="ops-menu btn btn-secondary btn-sm" aria-expanded={open} aria-controls="workspace-nav" aria-label="Open menu" onClick={(event) => { openerRef.current = event.currentTarget; setOpen((value) => !value); }}>
            <Menu aria-hidden="true" size={16} />
          </button>
          <div className="ops-heading">
            <nav className="ops-crumb" aria-label="Breadcrumb">
              <ol>
                <li>{APP_NAME}</li>
                <li aria-current="page">{title}</li>
              </ol>
            </nav>
            <p className="ops-title">{title}</p>
          </div>
          <div className="ops-tools">
            <RepoScanButton />
            <ThemeToggle />
            <AccountMenu label={email.slice(0, 1).toUpperCase()} items={[{ id: "sign-out", label: "Sign out", onSelect: signOut }]} />
          </div>
        </header>
        <main id="content" className="ops-content"><RoleProvider role={role}>{children}</RoleProvider></main>
        <SiteFooter />
        <nav className="ops-bottom" aria-label="Primary">
          {primary.map((item) => {
            const Icon = item.icon;
            const current = item.href === "/blog" ? pathname === "/blog" || pathname.startsWith("/blog/") : pathname === item.href;
            const label = "short" in item && item.short ? item.short : item.label;
            return (
              <Link key={item.href} href={item.href} aria-current={current ? "page" : undefined}>
                <Icon aria-hidden="true" size={16} />
                {label}
              </Link>
            );
          })}
          <button ref={moreRef} type="button" aria-expanded={open} aria-controls="workspace-nav" onClick={(event) => { openerRef.current = event.currentTarget; setOpen(true); }}>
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
  rail,
  onNavigate,
}: {
  item: (typeof items)[number];
  current: boolean;
  rail: boolean;
  onNavigate: () => void;
}) {
  const Icon = item.icon;
  const soon = "soon" in item && item.soon;
  return (
    <Link href={item.href} className="ops-item" aria-current={current ? "page" : undefined} aria-label={item.label} onClick={onNavigate}>
      <Icon aria-hidden="true" size={16} />
      <span className="ops-label">{item.label}</span>
      {soon ? <StatusChip tone="unknown" mark={false}>Soon</StatusChip> : null}
      {rail ? <span className="ops-tip" role="tooltip">{item.label}</span> : null}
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
