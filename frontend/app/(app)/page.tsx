import { OverviewPanel } from "../components/overview-panel";

export default function OverviewPage() {
  return <OverviewPanel allowSample={process.env.NODE_ENV !== "production"} />;
}
