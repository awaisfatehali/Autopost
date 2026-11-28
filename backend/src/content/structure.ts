import { allowedRepoPath } from "../fix/paths";
import type { MappedFile } from "../scan/map";

export type SiteStructure = {
  contentRoot: string;
  postTemplatePath: string | null;
  pageTemplatePath: string | null;
  blogIndexPath: string | null;
  sitemapPath: string | null;
  files: MappedFile[];
};

export function siteStructure(files: MappedFile[], contentRoot: string): SiteStructure {
  const html = files.filter((file) => file.filePath.endsWith(".html"));
  const posts = html.filter((file) => file.filePath.includes("/blog/") && !file.filePath.endsWith("/index.html"));
  const pages = html.filter((file) => !file.filePath.includes("/blog/"));
  const blogIndex = files.find((file) => file.filePath.endsWith("blog/index.html") || file.filePath.endsWith("/blog.html") || file.filePath === "blog.html");
  const sitemap = files.find((file) => file.filePath.endsWith("sitemap.xml"));
  const pageTemplate = pages.find((file) => !file.filePath.endsWith("index.html")) ?? pages[0] ?? null;
  return {
    contentRoot,
    postTemplatePath: posts[0]?.filePath ?? null,
    pageTemplatePath: pageTemplate?.filePath ?? null,
    blogIndexPath: blogIndex?.filePath ?? null,
    sitemapPath: sitemap?.filePath ?? null,
    files,
  };
}

const TOPIC_STOP = new Set(["and", "the", "for", "with", "our", "from", "your", "this", "that", "about", "what", "when", "into", "over", "than", "then", "them", "they", "have", "will", "your", "homeowners", "should", "know", "questions", "before", "choose"]);

export function onTopic(ideas: string[], context: string[], avoid: string[] = []): string[] {
  const keys = new Set(context.flatMap(topicWords));
  const blocked = avoid.map((item) => item.trim().toLowerCase()).filter((item) => item.length > 0);
  return ideas.filter((idea) => {
    const lower = idea.trim().toLowerCase();
    if (lower.length === 0 || blocked.some((item) => lower.includes(item))) {
      return false;
    }
    if (keys.size === 0) {
      return true;
    }
    return topicWords(idea).some((word) => keys.has(word));
  });
}

export function profileTopicIdeas(input: { businessName: string; services: string[]; serviceAreas: string[]; locations: string[] }): string[] {
  const places = [...input.serviceAreas, ...input.locations].map((item) => item.trim()).filter((item) => item.length > 0);
  const services = input.services.map((item) => item.trim()).filter((item) => item.length > 0);
  const ideas: string[] = [];
  for (const service of services) {
    ideas.push(places.length > 0 ? `${service} in ${places[0]}` : `${service} from ${input.businessName}`);
  }
  for (const place of places.slice(0, 4)) {
    const service = services[0];
    if (service !== undefined) {
      ideas.push(`What to know about ${service} in ${place}`);
    }
  }
  if (ideas.length === 0 && input.businessName.trim().length > 0) {
    ideas.push(`Questions customers ask ${input.businessName}`);
  }
  return ideas;
}

function topicWords(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 4 && !TOPIC_STOP.has(word));
}

export function unusedTopics(ideas: string[], existing: { title: string; foldKey: string }[]): string[] {
  const seen = new Set<string>();
  return ideas.filter((idea) => {
    const title = idea.trim().toLowerCase();
    if (seen.has(title)) {
      return false;
    }
    seen.add(title);
    const slug = slugFrom(idea) ?? "";
    return !existing.some((page) => page.title.trim().toLowerCase() === title || page.foldKey === `/${slug}` || page.foldKey.endsWith(`/${slug}`));
  }).slice(0, 5);
}

export function slugFrom(value: string): string | null {
  const slug = value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : null;
}

export function indexHref(indexPath: string, postPath: string): string {
  const indexDir = indexPath.split("/").slice(0, -1);
  const postParts = postPath.split("/");
  let shared = 0;
  while (shared < indexDir.length && indexDir[shared] === postParts[shared]) {
    shared += 1;
  }
  return [...indexDir.slice(shared).map(() => ".."), ...postParts.slice(shared)].join("/");
}

export function contentPath(contentRoot: string, kind: "blog" | "page", slug: string): string | null {
  if (slugFrom(slug) !== slug) {
    return null;
  }
  const relative = kind === "blog" ? `blog/${slug}.html` : `${slug}.html`;
  const root = contentRoot.replace(/^\/+|\/+$/g, "");
  const path = root.length === 0 ? relative : `${root}/${relative}`;
  return allowedRepoPath(contentRoot, path) === null ? path : null;
}
