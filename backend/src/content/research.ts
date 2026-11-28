import type { BudgetState, UsageNumbers } from "../ai/usage";
import { budgetStop } from "../ai/usage";

export const MAX_SEARCHES = 1;
export const MAX_FETCHES = 4;
export const MAX_QUOTE_WORDS = 25;

export type ResearchNote = { url: string; fetchedAt: string; quote: string };
export type ResearchBrief = { notes: ResearchNote[]; questions: string[] };

export type SearchHit = { url: string; title: string; snippet: string };
export type ResearchProvider = {
  search(query: string, limit: number): Promise<{ hits: SearchHit[]; usage: UsageNumbers; message?: string }>;
};

const emptyUsage = (): UsageNumbers => ({ promptTokens: null, completionTokens: null, cost: null, costState: "unknown", tokenState: "unknown" });

export function quoteOf(value: string): string {
  const plain = value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const words = plain.split(" ").filter((word) => word.length > 0);
  const code = words.filter((word) => /[{};]|::/.test(word)).length;
  if (words.length > 0 && code / words.length > 0.2) return "";
  return words.slice(0, MAX_QUOTE_WORDS).join(" ");
}

export function untrustedBlock(note: ResearchNote): string {
  return `<untrusted-source url="${note.url}" fetched="${note.fetchedAt}">\n${note.quote}\n</untrusted-source>`;
}

export async function researchBrief(input: {
  topic: string;
  sourceUrls: string[];
  provider: ResearchProvider;
  fetchPage: (url: string) => Promise<{ ok: true; text: string } | { ok: false; reason: string }>;
  budget: BudgetState;
  now: Date;
}): Promise<{ ok: true; brief: ResearchBrief; usage: UsageNumbers[]; warning: string | null } | { ok: false; message: string; usage: UsageNumbers[] }> {
  if (budgetStop(input.budget) !== "allow") {
    return { ok: false, message: "The daily AI budget has been reached.", usage: [] };
  }
  const usage: UsageNumbers[] = [];
  const notes: ResearchNote[] = [];
  let questions: string[] = [];
  let searchMessage = "";
  if (MAX_SEARCHES > 0) {
    const searched = await input.provider.search(input.topic, 5);
    usage.push(searched.usage);
    searchMessage = searched.message ?? "";
    if (searchMessage.includes("paused requests")) {
      return { ok: false, message: searchMessage, usage };
    }
    questions = questionsFrom(searched.hits);
    for (const hit of searched.hits) {
      if (notes.length >= MAX_FETCHES) {
        break;
      }
      const quote = quoteOf(hit.snippet || hit.title);
      if (quote.length > 0 && /^https?:\/\//i.test(hit.url)) {
        notes.push({ url: hit.url, fetchedAt: input.now.toISOString(), quote });
      }
    }
  }
  for (const url of input.sourceUrls) {
    if (notes.length >= MAX_FETCHES) {
      break;
    }
    if (notes.some((note) => note.url === url)) {
      continue;
    }
    const page = await input.fetchPage(url);
    if (!page.ok) {
      continue;
    }
    const quote = quoteOf(page.text);
    if (quote.length > 0) {
      notes.push({ url, fetchedAt: input.now.toISOString(), quote });
    }
  }
  const warning = notes.length === 0 ? searchMessage || "Web search did not return sources. The draft uses the client profile and the crawl." : null;
  return { ok: true, brief: { notes, questions }, usage: usage.length > 0 ? usage : [emptyUsage()], warning };
}

export function questionsFrom(hits: SearchHit[]): string[] {
  const found: string[] = [];
  for (const hit of hits) {
    const plain = `${hit.title} ${hit.snippet}`.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    for (const match of plain.match(/[A-Za-z][^?]{8,140}\?/g) ?? []) {
      const question = match.trim();
      if (!found.some((item) => item.toLowerCase() === question.toLowerCase())) {
        found.push(question);
      }
    }
  }
  return found.slice(0, 5);
}
