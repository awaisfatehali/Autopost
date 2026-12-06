import { Suspense } from "react";

import { SocialPanel } from "../../components/social-panel";

export default function SocialPage() {
  return (
    <Suspense fallback={<p className="quiet">Loading posts…</p>}>
      <SocialPanel />
    </Suspense>
  );
}
