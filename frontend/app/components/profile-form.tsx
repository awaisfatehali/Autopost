"use client";

import { useEffect, useState } from "react";

import { Check } from "lucide-react";

import { api, errorMessage } from "../lib/api";
import { Button } from "./ui/button";
import { Dialog } from "./ui/overlay";
import { StatusChip } from "./ui/status";

type Handle = { platform: string; handle: string; profileUrl: string };
type Profile = {
  businessName: string;
  brandColors: { primary: string; secondary: string };
  services: string[];
  locations: string[];
  serviceAreas: string[];
  targetCustomers: string;
  toneOfVoice: string;
  allowedFacts: string[];
  topicsToAvoid: string[];
  competitorUrls: string[];
  sourceUrls: string[];
  callToAction: string;
  disclaimers: string;
  socialHandles: Handle[];
  siteUrl: string;
  repoOwner: string;
  repoName: string;
  defaultBranch: string;
  contentRoot: string;
  installationId: string;
  targetId: string;
  ignoreRobots?: boolean;
};

const empty: Profile = {
  businessName: "",
  brandColors: { primary: "#1e3f34", secondary: "#8a6424" },
  services: [],
  locations: [],
  serviceAreas: [],
  targetCustomers: "",
  toneOfVoice: "",
  allowedFacts: [],
  topicsToAvoid: [],
  competitorUrls: [],
  sourceUrls: [],
  callToAction: "",
  disclaimers: "",
  socialHandles: [],
  siteUrl: "",
  repoOwner: "",
  repoName: "",
  defaultBranch: "main",
  contentRoot: "",
  installationId: "",
  targetId: "",
};

export function ProfileForm() {
  const [profile, setProfile] = useState<Profile>(empty);
  const [exists, setExists] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ignoreRobots, setIgnoreRobots] = useState(false);
  const [confirmRobots, setConfirmRobots] = useState(false);
  const [ready, setReady] = useState(false);
  const [baseline, setBaseline] = useState("");

  useEffect(() => {
    void api("/api/profile", "GET").then((result) => {
      if (isRecord(result.data) && isProfile(result.data.profile)) {
        setProfile(result.data.profile);
        setBaseline(JSON.stringify(result.data.profile));
        setExists(true);
        setIgnoreRobots(result.data.profile.ignoreRobots === true);
      }
      setReady(true);
    });
  }, []);

  function save() {
    const fields = {
      businessName: profile.businessName,
      brandColors: profile.brandColors,
      services: lines(profile.services),
      locations: lines(profile.locations),
      serviceAreas: lines(profile.serviceAreas),
      targetCustomers: profile.targetCustomers,
      toneOfVoice: profile.toneOfVoice,
      allowedFacts: lines(profile.allowedFacts),
      topicsToAvoid: lines(profile.topicsToAvoid),
      competitorUrls: lines(profile.competitorUrls),
      sourceUrls: lines(profile.sourceUrls),
      callToAction: profile.callToAction,
      disclaimers: profile.disclaimers,
      socialHandles: profile.socialHandles.filter((item) => item.handle.trim().length > 0 && item.profileUrl.trim().length > 0),
    };
    const body = exists ? fields : { ...fields, siteUrl: profile.siteUrl, repoOwner: profile.repoOwner, repoName: profile.repoName, defaultBranch: profile.defaultBranch, contentRoot: profile.contentRoot, installationId: profile.installationId };
    void api("/api/profile", "PUT", body, { success: { title: "Profile saved", message: "Your profile is saved.", next: "Later AI tasks will follow these facts." } }).then((result) => {
      if ((result.status === 200 || result.status === 201) && isRecord(result.data) && isProfile(result.data.profile)) {
        setProfile(result.data.profile);
        setBaseline(JSON.stringify(result.data.profile));
        setExists(true);
        setErrors({});
        return;
      }
      setErrors(fieldErrors(result.data));
    });
  }

  if (!ready) {
    return (
      <div className="record" aria-busy="true" aria-label="Loading profile">
        <div className="dash-card dash-skel" data-shape="rows"><span /><span /><span /></div>
        <div className="dash-card dash-skel" data-shape="rows"><span /><span /><span /></div>
      </div>
    );
  }

  const savedMark = exists;
  const dirty = baseline.length === 0 || JSON.stringify(profile) !== baseline;

  return (
    <div className="record">
      <header className="dash-head">
        <div>
          <h1>Client profile</h1>
          <p className="dash-meta">Every later AI task must follow this profile. Facts outside the allowed list are not permitted.</p>
        </div>
        {dirty ? <StatusChip tone="attention">Unsaved changes</StatusChip> : exists ? <span className="saved-mark"><Check size={16} aria-hidden="true" /> Saved</span> : <StatusChip tone="unknown">Not saved</StatusChip>}
      </header>
      <label className="switch">
        <input
          type="checkbox"
          checked={ignoreRobots}
          onChange={(event) => {
            if (event.target.checked) {
              setConfirmRobots(true);
              return;
            }
            void api("/api/profile/robots", "POST", { ignoreRobots: false, confirm: false }, { success: { title: "Robots rules are on", message: "The crawl will follow robots.txt.", next: "Start a crawl when you want fresh results." } }).then((result) => {
              if (result.ok) {
                setIgnoreRobots(false);
              }
            });
          }}
        />
        <span className="switch-ui" aria-hidden="true" />
        Ignore robots.txt (I manage this site)
      </label>
      <Dialog open={confirmRobots} title="Ignore robots.txt?" onClose={() => setConfirmRobots(false)}>
        <p>The crawl will fetch pages your robots.txt tells crawlers to skip. Turn this on only if you manage this site.</p>
        <Button type="button" onClick={() => {
          setConfirmRobots(false);
          void api("/api/profile/robots", "POST", { ignoreRobots: true, confirm: true }, { success: { title: "Robots rules are off", message: "The crawl will fetch pages robots.txt asks crawlers to skip.", next: "Use this only because you manage the site." } }).then((result) => {
            if (result.ok) {
              setIgnoreRobots(true);
            }
          });
        }}>Turn it on</Button>
      </Dialog>
      <div className="record-layout">
      <nav className="record-nav" aria-label="Profile sections">
        <a href="#target">Website</a>
        <a href="#business">Business</a>
        <a href="#brand">Brand</a>
        <a href="#facts">Facts</a>
        <a href="#social">Contact</a>
      </nav>
      <div className="record-main">
      <section id="target" className="dash-card">
        <h2>Website target</h2>
        <p className="quiet">These fields identify the site. After the first save, use Change target. A new target is never compared with the previous site.</p>
        <div className="grid-2">
          <Text label="Site URL" value={profile.siteUrl} disabled={exists} saved={savedMark && profile.siteUrl.length > 0} error={messageFor(errors, "siteUrl")} onChange={(value) => setProfile({ ...profile, siteUrl: value })} />
          <Text label="Repository owner" value={profile.repoOwner} disabled={exists} saved={savedMark && profile.repoOwner.length > 0} error={messageFor(errors, "repoOwner")} onChange={(value) => setProfile({ ...profile, repoOwner: value })} />
          <Text label="Repository name" value={profile.repoName} disabled={exists} saved={savedMark && profile.repoName.length > 0} error={messageFor(errors, "repoName")} onChange={(value) => setProfile({ ...profile, repoName: value })} />
          <Text label="Default branch" value={profile.defaultBranch} disabled={exists} saved={savedMark && profile.defaultBranch.length > 0} error={messageFor(errors, "defaultBranch")} onChange={(value) => setProfile({ ...profile, defaultBranch: value })} />
          <Text label="Content root" value={profile.contentRoot} disabled={exists} saved={savedMark && profile.contentRoot.length > 0} error={messageFor(errors, "contentRoot")} onChange={(value) => setProfile({ ...profile, contentRoot: value })} />
          <Text label="Installation id" value={profile.installationId} disabled={exists} saved={savedMark && profile.installationId.length > 0} error={messageFor(errors, "installationId")} onChange={(value) => setProfile({ ...profile, installationId: value })} />
        </div>
        {exists ? <ChangeTarget current={profile} onChanged={setProfile} /> : null}
      </section>
      <section id="business" className="dash-card">
        <h2>Business</h2>
        <Text label="Business name" hint="The name used in drafts and on the site." value={profile.businessName} saved={savedMark && profile.businessName.length > 0} error={messageFor(errors, "businessName")} onChange={(value) => setProfile({ ...profile, businessName: value })} />
      </section>
      <section id="brand" className="dash-card">
        <h2>Brand</h2>
        <div className="brand-preview" style={{ background: safeColor(profile.brandColors.primary, "#1e3f34"), color: "#f7f3eb" }}>
          <strong>{profile.businessName || "Business name"}</strong>
          <span style={{ color: safeColor(profile.brandColors.secondary, "#e3c27a") }}>Accent</span>
        </div>
        <div className="grid-2">
          <ColorField label="Primary color" value={profile.brandColors.primary} saved={savedMark && profile.brandColors.primary.length > 0} error={messageFor(errors, "brandColors.primary")} onChange={(value) => setProfile({ ...profile, brandColors: { ...profile.brandColors, primary: value } })} />
          <ColorField label="Secondary color" value={profile.brandColors.secondary} saved={savedMark && profile.brandColors.secondary.length > 0} error={messageFor(errors, "brandColors.secondary")} onChange={(value) => setProfile({ ...profile, brandColors: { ...profile.brandColors, secondary: value } })} />
        </div>
        <Lines label="Services" value={profile.services} saved={savedMark && profile.services.length > 0} error={messageFor(errors, "services")} onChange={(value) => setProfile({ ...profile, services: value })} />
        <Lines label="Locations" value={profile.locations} saved={savedMark && profile.locations.length > 0} error={messageFor(errors, "locations")} onChange={(value) => setProfile({ ...profile, locations: value })} />
        <Lines label="Service areas" value={profile.serviceAreas} saved={savedMark && profile.serviceAreas.length > 0} error={messageFor(errors, "serviceAreas")} onChange={(value) => setProfile({ ...profile, serviceAreas: value })} />
      </section>
      <section id="facts" className="dash-card">
        <h2>Facts</h2>
        <Lines label="Target customers" hint="Who the writing should speak to." value={[profile.targetCustomers]} saved={savedMark && profile.targetCustomers.length > 0} error={messageFor(errors, "targetCustomers")} onChange={(value) => setProfile({ ...profile, targetCustomers: value.join("\n") })} />
        <Lines label="Tone of voice" value={[profile.toneOfVoice]} saved={savedMark && profile.toneOfVoice.length > 0} error={messageFor(errors, "toneOfVoice")} onChange={(value) => setProfile({ ...profile, toneOfVoice: value.join("\n") })} />
        <Lines label="Facts the AI may claim" value={profile.allowedFacts} saved={savedMark && profile.allowedFacts.length > 0} error={messageFor(errors, "allowedFacts")} onChange={(value) => setProfile({ ...profile, allowedFacts: value })} />
        <Suggestions onAccept={setProfile} />
        <Lines label="Topics to avoid" value={profile.topicsToAvoid} saved={savedMark && profile.topicsToAvoid.length > 0} error={messageFor(errors, "topicsToAvoid")} onChange={(value) => setProfile({ ...profile, topicsToAvoid: value })} />
        <Lines label="Competitor URLs" value={profile.competitorUrls} saved={savedMark && profile.competitorUrls.length > 0} error={messageFor(errors, "competitorUrls")} onChange={(value) => setProfile({ ...profile, competitorUrls: value })} />
        <Lines label="Source URLs" value={profile.sourceUrls} saved={savedMark && profile.sourceUrls.length > 0} error={messageFor(errors, "sourceUrls")} onChange={(value) => setProfile({ ...profile, sourceUrls: value })} />
        <Text label="Main call to action" value={profile.callToAction} saved={savedMark && profile.callToAction.length > 0} error={messageFor(errors, "callToAction")} onChange={(value) => setProfile({ ...profile, callToAction: value })} />
        <Lines label="Required disclaimers" value={[profile.disclaimers]} saved={savedMark && profile.disclaimers.length > 0} error={messageFor(errors, "disclaimers")} onChange={(value) => setProfile({ ...profile, disclaimers: value.join("\n") })} />
      </section>
      <section id="social" className="dash-card">
        <h2>Social handles</h2>
        {profile.socialHandles.map((item, index) => (
          <div className="grid-2" key={index}>
            <label>
              Platform
              <select value={item.platform} onChange={(event) => updateHandle(index, { ...item, platform: event.target.value })}>
                {["facebook", "instagram", "linkedin", "youtube", "x", "tiktok", "other"].map((platform) => <option key={platform} value={platform}>{platform}</option>)}
              </select>
            </label>
            <Text label="Handle" value={item.handle} error={messageFor(errors, `socialHandles.${index}.handle`)} onChange={(value) => updateHandle(index, { ...item, handle: value })} />
            <Text label="Profile URL" value={item.profileUrl} error={messageFor(errors, `socialHandles.${index}.profileUrl`)} onChange={(value) => updateHandle(index, { ...item, profileUrl: value })} />
          </div>
        ))}
        <button className="secondary" type="button" onClick={() => setProfile({ ...profile, socialHandles: [...profile.socialHandles, { platform: "facebook", handle: "", profileUrl: "" }] })}>Add handle</button>
      </section>
      {dirty ? (
        <div className="save-bar">
          <span>Unsaved changes</span>
          <Button type="button" variant="secondary" onClick={() => setProfile(baseline.length > 0 ? JSON.parse(baseline) as Profile : empty)}>Discard</Button>
          <Button type="button" onClick={save}>{exists ? "Save profile" : "Create profile"}</Button>
        </div>
      ) : null}
      </div>
      </div>
    </div>
  );

  function updateHandle(index: number, next: Handle) {
    const socialHandles = profile.socialHandles.map((item, itemIndex) => itemIndex === index ? next : item);
    setProfile({ ...profile, socialHandles });
  }
}

function ChangeTarget({ current, onChanged }: { current: Profile; onChanged: (profile: Profile) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(current);
  const [confirmHost, setConfirmHost] = useState("");
  const [message, setMessage] = useState("");

  return (
    <>
      <button className="secondary" type="button" onClick={() => { setDraft(current); setOpen(true); setMessage(""); }}>Change target</button>
      <dialog open={open} aria-labelledby="target-title">
        <form className="stack" onSubmit={(event) => {
          event.preventDefault();
          void api("/api/profile/target", "POST", {
            siteUrl: draft.siteUrl,
            repoOwner: draft.repoOwner,
            repoName: draft.repoName,
            defaultBranch: draft.defaultBranch,
            contentRoot: draft.contentRoot,
            installationId: draft.installationId,
            confirmHost,
          }).then((result) => {
            if (result.status === 200 && isRecord(result.data) && isProfile(result.data.profile)) {
              onChanged(result.data.profile);
              setOpen(false);
              return;
            }
            setMessage(errorMessage(result.data, "The target was not changed."));
          });
        }}>
          <h2 id="target-title">Change target</h2>
          <p>Previous crawls stay on the old target and will not be compared with this one. Type the new site host to confirm.</p>
          {message.length > 0 ? <p className="banner" role="alert">{message}</p> : null}
          <Text label="Site URL" value={draft.siteUrl} onChange={(value) => setDraft({ ...draft, siteUrl: value })} />
          <Text label="Repository owner" value={draft.repoOwner} onChange={(value) => setDraft({ ...draft, repoOwner: value })} />
          <Text label="Repository name" value={draft.repoName} onChange={(value) => setDraft({ ...draft, repoName: value })} />
          <Text label="Default branch" value={draft.defaultBranch} onChange={(value) => setDraft({ ...draft, defaultBranch: value })} />
          <Text label="Content root" value={draft.contentRoot} onChange={(value) => setDraft({ ...draft, contentRoot: value })} />
          <Text label="Installation id" value={draft.installationId} onChange={(value) => setDraft({ ...draft, installationId: value })} />
          <Text label="Type the new site host" value={confirmHost} onChange={setConfirmHost} />
          <div className="row">
            <button type="submit">Confirm change</button>
            <button className="secondary" type="button" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

function Suggestions({ onAccept }: { onAccept: (profile: Profile) => void }) {
  const [rows, setRows] = useState<{ kind: string; value: string; sourceUrl: string }[]>([]);
  useEffect(() => {
    void api("/api/profile/suggestions", "GET").then((result) => {
      if (!isRecord(result.data) || !Array.isArray(result.data.suggestions)) return;
      setRows(result.data.suggestions.flatMap((item) => {
        if (!isRecord(item) || typeof item.kind !== "string" || typeof item.value !== "string") return [];
        return [{ kind: item.kind, value: item.value, sourceUrl: typeof item.sourceUrl === "string" ? item.sourceUrl : "" }];
      }));
    });
  }, []);
  if (rows.length === 0) return null;
  return (
    <div className="stack">
      <p>Found on the site. Nothing is saved until you accept it.</p>
      {rows.map((row) => (
        <div key={`${row.kind}-${row.value}`}>
          <span>{row.kind}: {row.value}</span>
          <button className="secondary" type="button" onClick={() => {
            void api("/api/profile/suggestions/accept", "POST", row).then((result) => {
              if (result.status === 200 && isRecord(result.data) && isProfile(result.data.profile)) onAccept(result.data.profile);
            });
          }}>Accept</button>
        </div>
      ))}
    </div>
  );
}

function SavedMark() {
  return <span className="saved-mark"><Check size={14} aria-hidden="true" /> Saved</span>;
}

function Text({ label, value, onChange, disabled = false, error = "", saved = false, hint = "" }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean; error?: string; saved?: boolean; hint?: string }) {
  return (
    <label>
      <span className="label-row">{label}{saved && error.length === 0 ? <SavedMark /> : null}</span>
      <input value={value} disabled={disabled} aria-invalid={error.length > 0 || undefined} onChange={(event) => onChange(event.target.value)} />
      {error.length > 0 ? <span className="field-error">{error}</span> : null}
      {hint.length > 0 ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

function ColorField({ label, value, onChange, error = "", saved = false }: { label: string; value: string; onChange: (value: string) => void; error?: string; saved?: boolean }) {
  const hex = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#1e3f34";
  return (
    <label>
      <span className="label-row">{label}{saved && error.length === 0 ? <SavedMark /> : null}</span>
      <span className="swatch-field">
        <input type="color" aria-label={`${label} swatch`} value={hex} onChange={(event) => onChange(event.target.value)} />
        <input value={value} aria-invalid={error.length > 0 || undefined} onChange={(event) => onChange(event.target.value)} />
      </span>
      {error.length > 0 ? <span className="field-error">{error}</span> : <span className="field-hint">Use a hex color. The preview updates as you type.</span>}
    </label>
  );
}

function Lines({ label, value, onChange, error = "", saved = false, hint = "" }: { label: string; value: string[]; onChange: (value: string[]) => void; error?: string; saved?: boolean; hint?: string }) {
  return (
    <label>
      <span className="label-row">{label}{saved && error.length === 0 ? <SavedMark /> : null}</span>
      <textarea value={value.join("\n")} aria-invalid={error.length > 0 || undefined} onChange={(event) => onChange(splitLines(event.target.value))} />
      {error.length > 0 ? <span className="field-error">{error}</span> : null}
      {hint.length > 0 ? <span className="field-hint">{hint}</span> : <span className="field-hint">One item on each line.</span>}
    </label>
  );
}

function safeColor(value: string, fallback: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function splitLines(value: string): string[] {
  return value.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
}

function lines(value: string[]): string[] {
  return value.map((line) => line.trim()).filter((line) => line.length > 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function messageFor(errors: Record<string, string>, name: string): string {
  if (typeof errors[name] === "string") {
    return errors[name];
  }
  const nested = Object.keys(errors).find((key) => key.startsWith(`${name}.`));
  return nested === undefined ? "" : errors[nested] ?? "";
}

function fieldErrors(data: unknown): Record<string, string> {
  if (!isRecord(data) || !isRecord(data.fieldErrors)) {
    return {};
  }
  return Object.fromEntries(Object.entries(data.fieldErrors).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

function isProfile(value: unknown): value is Profile {
  return isRecord(value) && typeof value.businessName === "string" && typeof value.targetId === "string" && typeof value.siteUrl === "string";
}
