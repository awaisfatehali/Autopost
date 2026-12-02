"use client";

import { useState } from "react";
import { Button } from "../ui/button";
import { Checkbox, Radio, SelectField, Switch, TextArea, TextField } from "../ui/fields";
import { CountBadge, SeverityLegend, StatusChip, StatusMark } from "../ui/status";
import { Accordion, Tabs } from "../ui/disclosure";
import { Dialog, Drawer, Menu, Notice, ToastRegion, Tooltip } from "../ui/overlay";
import { Ledger } from "../ui/ledger";
import { DiffView } from "../ui/diff";
import { Stepper } from "../ui/stepper";
import { PunchList, Stamp } from "../ui/approval";
import { EmptyState, ErrorState, SkeletonBlock } from "../ui/states";
import type { FixPhase } from "../ui/types";

const swatches = [
  ["Page", "var(--bg)", "var(--text)"],
  ["Surface", "var(--surface-raised)", "var(--text)"],
  ["Primary", "var(--primary)", "var(--on-primary)"],
  ["Accent", "var(--accent)", "var(--bg)"],
  ["Success", "var(--success)", "var(--bg)"],
  ["Warning", "var(--warning)", "var(--bg)"],
  ["Danger", "var(--danger)", "var(--bg)"],
  ["Muted", "var(--surface)", "var(--muted)"],
];

export function DesignGallery() {
  const [dialog, setDialog] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [toast, setToast] = useState("");
  const [phase, setPhase] = useState<FixPhase>("approved");
  const [changed, setChanged] = useState("Updated line");
  const [saved, setSaved] = useState("");

  return (
    <div className="stack">
      <header className="page-head">
        <div className="stack">
          <h1>Design preview</h1>
          <p className="lede">Every control and state. Hidden from the main navigation.</p>
        </div>
      </header>
      <section className="catalog-block">
        <h2>Color</h2>
        <div className="theme-pair">
          {(["light", "dark"] as const).map((theme) => (
            <div key={theme} className="theme-frame" data-theme={theme}>
              <p className="dash-label">{theme}</p>
              <div className="swatch-row">
                {swatches.map(([name, color, background]) => (
                  <div key={name} className="swatch" style={{ color, background }}>{name}</div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="catalog-block">
        <h2>Buttons</h2>
        {(["primary", "secondary", "quiet", "destructive"] as const).map((variant) => (
          <div key={variant} className="row">
            <Button type="button" variant={variant}>{variant}</Button>
            <Button type="button" variant={variant} className="is-hover">{variant} hover</Button>
            <Button type="button" variant={variant} className="is-focus">{variant} focus</Button>
            <Button type="button" variant={variant} disabled>{variant} disabled</Button>
            <Button type="button" variant={variant} loading>{variant === "primary" ? "Signing in" : "Working"}</Button>
          </div>
        ))}
      </section>
      <section className="catalog-block">
        <h2>Fields</h2>
        <TextField label="Email" hint="The address for this account." />
        <TextField label="Site URL" error="Enter a full address, including https." />
        <SelectField label="Day" defaultValue="monday">
          <option value="monday">Monday</option>
          <option value="tuesday">Tuesday</option>
        </SelectField>
        <TextArea label="Disclaimer" hint="One or two sentences." />
        <Checkbox label="I reviewed this content" />
        <div className="row">
          <Radio name="sample-radio" label="By issue" defaultChecked />
          <Radio name="sample-radio" label="By page" />
        </div>
        <Switch label="Allow a paid model" />
      </section>
      <section className="catalog-block">
        <h2>Status</h2>
        <SeverityLegend />
        <div className="row">
          <StatusChip tone="attention" />
          <StatusChip tone="improve" />
          <StatusChip tone="good" />
          <StatusChip tone="unknown" />
          <CountBadge value={6} label="pages that need attention" />
        </div>
      </section>
      <section className="catalog-block">
        <h2>Accordion, tabs, menu</h2>
        <Accordion title="Page title repeats the business name" meta={<StatusMark tone="attention" />} defaultOpen>
          <p className="prose">Why it matters. A neighbor cannot tell the pages apart.</p>
        </Accordion>
        <Tabs
          label="Sample tabs"
          tabs={[
            { id: "one", label: "By issue", panel: <p>Issues grouped by the kind of fix.</p> },
            { id: "two", label: "By page", panel: <p>The same findings, grouped by page.</p> },
          ]}
        />
        <Tabs
          kind="segment"
          label="Sample segment"
          tabs={[
            { id: "all", label: "All", panel: <p>All conditions.</p> },
            { id: "now", label: "Needs attention", panel: <p>Only the flagged rows.</p> },
          ]}
        />
        <Menu
          label="Open menu"
          items={[
            { id: "report", label: "Download PDF", onSelect: () => setToast("Download PDF is on the report page.") },
            { id: "undo", label: "Undo", onSelect: () => setToast("Undo is available after a merge.") },
          ]}
        />
        <Tooltip label="What is a crawl?" text="A visit that reads the pages. It is not a ranking." />
      </section>
      <section className="catalog-block">
        <h2>Dialog, drawer, toast, notices</h2>
        <div className="row">
          <Button type="button" variant="secondary" onClick={() => setDialog(true)}>Open dialog</Button>
          <Button type="button" variant="secondary" onClick={() => setDrawer(true)}>Open drawer</Button>
          <Button type="button" variant="secondary" onClick={() => setToast("Settings saved in this preview.")}>Show toast</Button>
        </div>
        <Notice tone="info" title="Preview">This gallery does not write to the database.</Notice>
        <Notice tone="warning" title="Sensitive topic">This notice is the warning style.</Notice>
        <Notice tone="error" title="The crawl did not finish">Reload this page. The previous report is still available.</Notice>
        <Dialog open={dialog} title="Discard this draft?" onClose={() => setDialog(false)}>
          <p>Closing this dialog keeps the draft.</p>
          <Button type="button" variant="secondary" onClick={() => setDialog(false)}>Keep draft</Button>
        </Dialog>
        <Drawer open={drawer} title="Fix review" onClose={() => setDrawer(false)}>
          <p className="prose">The drawer is the review surface for a single fix.</p>
        </Drawer>
        <ToastRegion message={toast} onDismiss={() => setToast("")} />
      </section>
      <section className="catalog-block">
        <h2>Ledger</h2>
        <Ledger
          rows={[
            { path: "/estimate", tone: "Needs attention", pages: 1 },
            { path: "/contact", tone: "Good", pages: 1 },
            { path: "/about", tone: "Needs attention", pages: 2 },
          ]}
          columns={[
            { key: "path", label: "Page", sort: (row) => row.path, render: (row) => row.path },
            { key: "tone", label: "Condition", sort: (row) => row.tone, render: (row) => row.tone },
            { key: "pages", label: "Notes", sort: (row) => row.pages, render: (row) => row.pages },
          ]}
          rowKey={(row) => row.path}
          pageSize={2}
          expanded={(row) => <p>Details for {row.path}.</p>}
        />
      </section>
      <section className="catalog-block">
        <h2>Form section</h2>
        <form
          className="section-block"
          onSubmit={(event) => {
            event.preventDefault();
            setSaved("Saved in this preview.");
          }}
        >
          <h2>Voice and rules</h2>
          <TextField label="Tone of voice" defaultValue="Calm and specific." />
          <div className="save-bar">
            <Button type="submit">Save profile</Button>
            <span>{saved}</span>
          </div>
        </form>
      </section>
      <section className="catalog-block">
        <h2>Diff</h2>
        <DiffView
          path="example.md"
          changed={changed}
          onChange={setChanged}
          lines={[
            { kind: "skip", text: "12 unchanged lines" },
            { kind: "del", oldNo: 4, text: "Previous line" },
            { kind: "add", newNo: 4, text: changed },
          ]}
        />
      </section>
      <section className="catalog-block">
        <h2>Stepper and stamp</h2>
        <div className="row">
          {([
            ["draft", "Draft"],
            ["approved", "Approved"],
            ["pr", "Pull request open"],
            ["merged", "Merged"],
            ["undone", "Undo"],
          ] as const).map(([item, label]) => (
            <Button key={item} type="button" variant="secondary" onClick={() => setPhase(item)}>{label}</Button>
          ))}
        </div>
        <Stepper phase={phase} />
        {phase !== "draft" ? <Stamp animate={phase === "approved"} /> : null}
      </section>
      <section className="catalog-block">
        <h2>Punch list</h2>
        <PunchList items={[{ id: "example", title: "Example row", detail: "Open, fixed, and skipped marks use this row.", tone: "attention", state: "open" }]} />
      </section>
      <section className="catalog-block">
        <h2>Loading, empty, error</h2>
        <SkeletonBlock />
        <EmptyState title="No crawl yet">Run the first crawl to build the punch list.</EmptyState>
        <ErrorState title="The overview did not load">Reload this page. Saved approvals are unchanged.</ErrorState>
      </section>
    </div>
  );
}
