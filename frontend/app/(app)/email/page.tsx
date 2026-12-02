import { Mail } from "lucide-react";

import { Soon } from "../../components/soon";

export default function EmailPage() {
  return <Soon icon={<Mail size={22} />} title="Weekly email" body="A weekly note is planned after a crawl finishes. Nothing is queued, and this page stays out of the navigation until it can send one." />;
}
