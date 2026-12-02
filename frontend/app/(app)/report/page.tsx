import { FileBarChart } from "lucide-react";

import { Soon } from "../../components/soon";

export default function ReportPage() {
  return <Soon icon={<FileBarChart size={22} />} title="Report" body="A written report is planned from a finished crawl. This page stays out of the navigation until a report can be opened." />;
}