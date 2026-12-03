"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { api } from "../lib/api";
import { Dialog } from "./ui/overlay";
import { toggleTheme } from "./theme";

const pages = [
  { href: "/", label: "Overview" },
  { href: "/crawl", label: "Crawl and audit" },
  { href: "/fixes", label: "Fixes" },
  { href: "/blog", label: "Blog" },
  { href: "/new-pages", label: "New pages" },
  { href: "/social", label: "Social" },
  { href: "/profile", label: "Client profile" },
  { href: "/settings", label: "Settings" },
] as const;

type Command = { id: string; label: string; run: () => void };

export function CommandPalette({
  open,
  onClose,
  onToggleSidebar,
}: {
  open: boolean;
  onClose: () => void;
  onToggleSidebar: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  function close() {
    setQuery("");
    setActive(0);
    onClose();
  }

  function runCrawl() {
    void api("/api/crawls", "POST", {}, {
      progress: "Starting the crawl.",
      success: { title: "Crawl started", message: "Crawl started. Results appear on this page when it finishes, usually within a few minutes.", next: "You can leave this page and come back." },
    });
    close();
  }

  const commands: Command[] = [
    ...pages.map((page) => ({
      id: page.href,
      label: `Go to ${page.label}`,
      run: () => {
        router.push(page.href);
        close();
      },
    })),
    { id: "crawl", label: "Run crawl", run: runCrawl },
    { id: "theme", label: "Toggle theme", run: () => { toggleTheme(); close(); } },
    { id: "sidebar", label: "Collapse or expand the sidebar", run: () => { onToggleSidebar(); close(); } },
  ];
  const shown = commands.filter((command) => command.label.toLowerCase().includes(query.trim().toLowerCase()));
  const current = shown[Math.min(active, Math.max(shown.length - 1, 0))];

  return (
    <Dialog open={open} title="Search the workspace" className="command-dialog" onClose={close}>
      <input
        value={query}
        aria-label="Filter commands"
        placeholder="Type a page or action"
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((value) => Math.min(value + 1, Math.max(shown.length - 1, 0)));
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((value) => Math.max(value - 1, 0));
          }
          if (event.key === "Enter" && current) {
            event.preventDefault();
            current.run();
          }
        }}
      />
      <ul className="command-list" role="listbox" aria-label="Commands">
        {shown.length === 0 ? <li className="command-empty">No matching commands.</li> : shown.map((command, index) => (
          <li key={command.id}>
            <button type="button" role="option" aria-selected={command.id === current?.id} onMouseEnter={() => setActive(index)} onClick={command.run}>
              {command.label}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
