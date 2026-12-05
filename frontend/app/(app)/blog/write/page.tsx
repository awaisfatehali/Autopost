import { Suspense } from "react";

import { WriteArticlePage } from "../../../components/blog/write-article-page";
import { LoadingSpinner } from "../../../components/ui/loading-spinner";

export default function Page() {
  return (
    <Suspense fallback={<LoadingSpinner label="Writing article…" />}>
      <WriteArticlePage />
    </Suspense>
  );
}
