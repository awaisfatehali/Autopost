export type Claim = { text: string; kind: "number" | "date" | "price" | "name"; confirmed: boolean };

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";

export function extractClaims(body: string): Claim[] {
  const found: Claim[] = [];
  const push = (kind: Claim["kind"], match: RegExpMatchArray | null) => {
    for (const item of match ?? []) {
      const text = item.trim().replace(/\s+/g, " ");
      if (text.length > 0 && !found.some((claim) => claim.text.toLowerCase() === text.toLowerCase())) {
        found.push({ text, kind, confirmed: false });
      }
    }
  };
  for (const block of body.split(/<\/(?:p|h1|h2|h3|li|blockquote)>/i)) {
    const plain = block.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    push("price", plain.match(/[$£€]\s?\d[\d,]*(?:\.\d+)?/g));
    push("number", plain.match(/\b\d+(?:\.\d+)?\s?%/g));
    push("date", plain.match(new RegExp(`\\b(?:${MONTHS})\\s+\\d{1,2},?\\s+\\d{4}\\b|\\b(?:19|20)\\d{2}\\b`, "g")));
    push("name", plain.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b/g));
  }
  return found;
}

export function unmatchedClaims(claims: Claim[], corpus: string): Claim[] {
  const known = corpus.toLowerCase();
  return claims.map((claim) => ({ ...claim, confirmed: claim.confirmed || known.includes(claim.text.toLowerCase()) }));
}

export function claimsBlockApproval(claims: Claim[]): boolean {
  return claims.some((claim) => !claim.confirmed);
}
