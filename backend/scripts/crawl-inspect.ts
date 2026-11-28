import { getDb } from "../src/db";
import { getPageModel } from "../src/crawl/site-data";

async function main(): Promise<void> {
  const path = process.argv[2] ?? "";
  if (path.length === 0) {
    process.stderr.write("Pass a page path.\n");
    process.exitCode = 1;
    return;
  }
  const db = await getDb();
  const run = await db.collection<{ runId: string; targetId: string }>("crawl_runs").find({ status: "completed" }).sort({ finishedAt: -1 }).limit(1).next();
  if (run === null) {
    process.stdout.write("No completed crawl is stored.\n");
    return;
  }
  const pages = await db.collection<{ foldKey: string; finalUrl?: string }>("crawl_pages").find({ runId: run.runId }, { projection: { _id: 0, foldKey: 1, finalUrl: 1 } }).toArray();
  const match = pages.find((page) => page.foldKey === path || (page.finalUrl ?? "").endsWith(path));
  if (match === undefined) {
    process.stdout.write("That page is not in the latest crawl.\n");
    return;
  }
  const model = await getPageModel(db, run.targetId, match.foldKey);
  const content = model?.content as { text?: string } | undefined;
  if (content?.text) content.text = content.text.slice(0, 200);
  process.stdout.write(`${JSON.stringify(model, null, 2)}\n`);
}

main().catch(() => {
  process.stderr.write("The page record could not be read.\n");
  process.exitCode = 1;
});
