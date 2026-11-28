import { CrawlSettings } from "../../components/crawl-settings";
import { SettingsForm } from "../../components/settings-form";

export default function SettingsPage() {
  return (
    <div className="stack">
      <SettingsForm />
      <CrawlSettings />
    </div>
  );
}
