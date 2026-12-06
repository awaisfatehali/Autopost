export function cleanCaption(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function captionOk(caption: string, corpus: string): boolean {
  const text = cleanCaption(caption);
  if (text.length < 40 || text.length > 400 || /https?:/i.test(text)) {
    return false;
  }
  const hay = corpus.toLowerCase();
  const numbers = text.match(/\d[\d,]*/g) ?? [];
  return numbers.every((item) => hay.includes(item.toLowerCase()));
}

export function publishAllowed(input: { accountStatus: "connected" | "needs_reconnect" | "missing"; source: "autopost" | "custom"; autopostOn: boolean }): boolean {
  if (input.accountStatus !== "connected") {
    return false;
  }
  return input.source === "custom" || input.autopostOn;
}

export function holdForWorker(when: "now" | "later"): "publishing" | "scheduled" {
  return when === "now" ? "publishing" : "scheduled";
}
