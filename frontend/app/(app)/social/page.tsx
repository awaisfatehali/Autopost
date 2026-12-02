import { Share2 } from "lucide-react";
import Link from "next/link";

import { Soon } from "../../components/soon";

export default function SocialPage() {
  return (
    <div className="stack">
      <Soon icon={<Share2 size={22} />} title="Social" body="Handles are stored on the client profile. Drafting posts is planned, and nothing is generated from this page yet." />
      <p><Link href="/profile">Open the client profile</Link></p>
    </div>
  );
}
