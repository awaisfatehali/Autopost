const ALLOWED = new Set(["a", "an", "the", "and", "or", "of", "for", "to", "in", "on", "with", "from", "this", "that", "page", "home", "your", "our", "is", "are", "be", "at"]);

export function inventedClaim(proposal: string, context: string): string | null {
  const known = new Set(words(context));
  const novel = words(proposal).filter((word) => word.length > 3 && !ALLOWED.has(word) && !known.has(word));
  if (novel.length === 0) {
    return null;
  }
  return `The draft uses “${novel[0]}”, which is not in the profile, the crawl, or this page.`;
}

function words(value: string): string[] {
  return value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}
