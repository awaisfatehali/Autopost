import { getDb } from "../src/db";

const collections = ["crawl_pages", "crawl_content", "crawl_links", "crawl_images", "crawl_site", "crawl_clusters", "crawl_findings"];

async function main(): Promise<void> {
  const db = await getDb();
  const run = await db.collection("crawl_runs").find({ status: "completed" }).sort({ finishedAt: -1 }).limit(1).next();
  if (run === null) {
    process.stdout.write("No completed crawl is stored.\n");
    return;
  }
  const counts: Record<string, number> = {};
  let bytes = 0;
  for (const name of collections) {
    const rows = await db.collection(name).find({ runId: run.runId }).toArray();
    counts[name] = rows.length;
    bytes += Buffer.byteLength(JSON.stringify(rows.map((row) => {
      const { _id, ...copy } = row;
      void _id;
      if (typeof copy.text === "string") copy.text = copy.text.slice(0, 200);
      return copy;
    })));
  }
  const sample = await db.collection("crawl_content").findOne({ runId: run.runId }, { projection: { _id: 0 } });
  if (sample && typeof sample.text === "string") sample.text = sample.text.slice(0, 200);
  const site = await db.collection("crawl_site").findOne({ runId: run.runId }, { projection: { _id: 0, health: 1, schemaVersion: 1 } });
  process.stdout.write(`${JSON.stringify({ runId: run.runId, schemaVersion: run.schemaVersion ?? site?.schemaVersion ?? 1, counts, bytes, health: site?.health ?? null, sample }, null, 2)}\n`);
}

main().catch(() => {
  process.stderr.write("The crawl report could not be read.\n");
  process.exitCode = 1;
});
