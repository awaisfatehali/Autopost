export function cleanCaption(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function withSiteLink(caption: string, siteUrl: string): string {
  const link = siteUrl.trim();
  if (link.length === 0 || caption.includes(link)) {
    return caption;
  }
  const joined = `${caption} ${link}`;
  if (joined.length <= 500) {
    return joined;
  }
  const room = Math.max(0, 500 - link.length - 1);
  const body = caption.slice(0, room).replace(/\s+\S*$/, "").trim();
  return body.length === 0 ? link.slice(0, 500) : `${body} ${link}`;
}

export function headlineFrom(caption: string, business: string): string {
  const sentence = caption.split(/[.!?]/)[0]?.replace(/\s+/g, " ").trim() ?? "";
  const line = sentence.split(" ").filter((word) => word.length > 0).slice(0, 8).join(" ");
  if (line.length >= 8) {
    return line.length > 64 ? line.slice(0, 64).replace(/\s+\S*$/, "").trim() : line;
  }
  return business.trim().slice(0, 64);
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
