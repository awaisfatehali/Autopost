export type Severity = "attention" | "improvement";
export type Topic = "titles" | "headings" | "social" | "structured" | "images" | "indexing" | "speed" | "files";
export type Fixability = "manual" | "mechanical" | "ai_assisted";

export type RuleCopy = {
  id: string;
  topic: Topic;
  severity: Severity;
  title: string;
  why: string;
  how: string;
  fixability: Fixability;
};

export const RULES: readonly RuleCopy[] = [
  { id: "title.missing", topic: "titles", severity: "attention", title: "A page has no title", why: "The title is the name people see in search results and in the browser tab.", how: "Give the page one clear title that says what it is about.", fixability: "ai_assisted" },
  { id: "title.empty", topic: "titles", severity: "attention", title: "A page title is blank", why: "A blank title is the same as no title in search results.", how: "Write the page name in the title.", fixability: "ai_assisted" },
  { id: "title.duplicate", topic: "titles", severity: "attention", title: "Two pages use the same title", why: "Search results cannot tell those pages apart.", how: "Give each page its own title.", fixability: "ai_assisted" },
  { id: "title.too-long", topic: "titles", severity: "improvement", title: "A title is too long", why: "Long titles get cut off in search results.", how: "Shorten the title to about one short sentence.", fixability: "ai_assisted" },
  { id: "title.too-short", topic: "titles", severity: "improvement", title: "A title is too short", why: "A very short title does not say what the page is about.", how: "Add a few words so the title names the page clearly.", fixability: "ai_assisted" },
  { id: "description.missing", topic: "titles", severity: "improvement", title: "A page has no search summary", why: "The summary is the short text under the title in search results.", how: "Add one or two sentences that describe the page.", fixability: "ai_assisted" },
  { id: "description.empty", topic: "titles", severity: "improvement", title: "A search summary is blank", why: "A blank summary gives search results nothing to show under the title.", how: "Write one or two sentences, or remove the empty summary.", fixability: "ai_assisted" },
  { id: "description.duplicate", topic: "titles", severity: "improvement", title: "Two pages use the same summary", why: "The same summary on two pages makes both look unfinished.", how: "Write a summary that matches each page.", fixability: "ai_assisted" },
  { id: "description.too-long", topic: "titles", severity: "improvement", title: "A search summary is too long", why: "Long summaries get cut off in search results.", how: "Shorten the summary to about two sentences.", fixability: "ai_assisted" },
  { id: "description.too-short", topic: "titles", severity: "improvement", title: "A search summary is too short", why: "A very short summary does not explain the page.", how: "Add a sentence or two about the page.", fixability: "ai_assisted" },
  { id: "heading.missing-h1", topic: "headings", severity: "attention", title: "A page has no main heading", why: "The main heading tells people and search engines what the page is about.", how: "Add one main heading at the top of the page.", fixability: "ai_assisted" },
  { id: "heading.multiple-h1", topic: "headings", severity: "improvement", title: "A page has more than one main heading", why: "One main heading makes it clear what the page is about.", how: "Keep one main heading. Use smaller headings for the sections under it.", fixability: "mechanical" },
  { id: "heading.duplicate-h1", topic: "headings", severity: "improvement", title: "Two pages use the same main heading", why: "Pages that share a heading are harder to tell apart.", how: "Use a heading that belongs to that page only.", fixability: "ai_assisted" },
  { id: "heading.skipped-level", topic: "headings", severity: "improvement", title: "A heading skips a size", why: "Jumping from a large heading to a much smaller one makes the page harder to follow.", how: "Use the next heading size instead of skipping one.", fixability: "mechanical" },
  { id: "canonical.missing", topic: "indexing", severity: "improvement", title: "A page does not name its preferred address", why: "Without a preferred address, copies of the page can compete with each other in search.", how: "Name this page's own address as the one search engines should use.", fixability: "mechanical" },
  { id: "canonical.elsewhere", topic: "indexing", severity: "improvement", title: "The preferred address points somewhere else", why: "The page is telling search engines that another address is the real page.", how: "Set the preferred address to this page, unless you want people to find the other address instead.", fixability: "manual" },
  { id: "canonical.points-to-error", topic: "indexing", severity: "attention", title: "The preferred address does not open", why: "Search engines are being sent to a page that does not load.", how: "Set the preferred address to a page that opens.", fixability: "manual" },
  { id: "canonical.points-to-redirect", topic: "indexing", severity: "improvement", title: "The preferred address sends people elsewhere", why: "The preferred address should be the page that opens, not a stop along the way.", how: "Set the preferred address to the page that actually opens.", fixability: "mechanical" },
  { id: "url.alias", topic: "indexing", severity: "improvement", title: "Two addresses show the same page", why: "Extra addresses can split attention away from the page you want people to find.", how: "Keep one address, and send the others to it.", fixability: "mechanical" },
  { id: "og.missing", topic: "social", severity: "improvement", title: "A shared link has no preview", why: "Facebook and similar sites need a title, a short summary, and a picture to build the card people see when the page is shared.", how: "Add a share title, a short summary, and a picture for that card.", fixability: "ai_assisted" },
  { id: "twitter.missing", topic: "social", severity: "improvement", title: "A shared link on X has no preview style", why: "Without it, a link shared on X may not show a proper card.", how: "Choose a simple card style for links shared on X.", fixability: "mechanical" },
  { id: "structured-data.missing", topic: "structured", severity: "improvement", title: "A page has no extra details for search", why: "Those details can make the page eligible for a richer result in search.", how: "Add a short description of what the page is, in the form search engines read.", fixability: "ai_assisted" },
  { id: "structured-data.invalid", topic: "structured", severity: "attention", title: "The extra search details are broken", why: "Search engines ignore them, so the richer result does not appear.", how: "Correct those details so they can be read.", fixability: "mechanical" },
  { id: "link.broken", topic: "headings", severity: "attention", title: "A link on this site is broken", why: "People reach a missing page instead of the one they expected.", how: "Point the link at a page that exists, or remove it.", fixability: "manual" },
  { id: "link.empty-anchor", topic: "headings", severity: "attention", title: "A link has no name", why: "A link with no words is invisible to anyone who does not see the page, and search engines cannot tell where it goes.", how: "Give the link a visible name. If it is only a picture, describe where the picture leads.", fixability: "mechanical" },
  { id: "link.generic-anchor", topic: "headings", severity: "improvement", title: "A link name does not say where it goes", why: "Names such as click here or read more do not describe the next page.", how: "Name the link with the page or action it opens.", fixability: "ai_assisted" },
  { id: "link.redirect", topic: "headings", severity: "improvement", title: "A link goes to an address that sends people on", why: "An extra stop slows the visit and can be avoided.", how: "Point the link at the page that actually opens.", fixability: "mechanical" },
  { id: "redirect.chain", topic: "indexing", severity: "attention", title: "An address sends people through more than one stop", why: "Each extra stop slows the visit and can lose people along the way.", how: "Send the first address straight to the final page.", fixability: "manual" },
  { id: "redirect.off-host", topic: "indexing", severity: "attention", title: "An address on this site sends people to another site", why: "The check stops there so it does not leave your site.", how: "Confirm that sending people to the other site is what you want.", fixability: "manual" },
  { id: "image.alt-missing", topic: "images", severity: "attention", title: "An image has no description", why: "People who cannot see the image do not know what it shows.", how: "Add a short description of the picture. Leave it blank only if the picture is decoration.", fixability: "ai_assisted" },
  { id: "image.oversized", topic: "images", severity: "improvement", title: "An image file is very large", why: "Large images make the page slow to open.", how: "Save a smaller copy of the image and use that.", fixability: "manual" },
  { id: "viewport.missing", topic: "indexing", severity: "attention", title: "A page is not set up for phones", why: "Phones may show the page zoomed out and hard to read.", how: "Tell the page to fit a phone screen.", fixability: "mechanical" },
  { id: "language.missing", topic: "indexing", severity: "improvement", title: "A page does not say which language it uses", why: "Browsers and search engines use that to read the page correctly.", how: "Say the page is in English, or in whichever language it uses.", fixability: "mechanical" },
  { id: "indexability.noindex", topic: "indexing", severity: "improvement", title: "A page asks search engines to skip it", why: "Search engines are being told to leave this page out of results.", how: "Allow the page in search if you want people to find it.", fixability: "manual" },
  { id: "https.not-enforced", topic: "indexing", severity: "attention", title: "The site still allows the less secure address", why: "The same page can look like two copies, one secure and one not.", how: "Send every visitor from the old address to the secure one, and keep them there.", fixability: "manual" },
  { id: "hreflang.invalid-code", topic: "indexing", severity: "improvement", title: "A language link uses a code search engines do not recognize", why: "Search engines ignore a language mark that is not a real language.", how: "Use a real language, such as English, or mark one address as the default.", fixability: "mechanical" },
  { id: "hreflang.missing-self", topic: "indexing", severity: "improvement", title: "The language list leaves this page out", why: "A page that lists other languages should also list itself.", how: "Add this page to its own language list.", fixability: "mechanical" },
  { id: "content.thin", topic: "headings", severity: "improvement", title: "A page has very little text", why: "A page with only a few sentences rarely explains the subject on its own.", how: "Add the explanation as text on the page, not only inside a picture.", fixability: "ai_assisted" },
  { id: "page.deep", topic: "indexing", severity: "improvement", title: "A page is far from the home page", why: "A page that takes four or more clicks to reach is easier to miss.", how: "Link to it from a page closer to the home page.", fixability: "manual" },
  { id: "mixed.http-asset", topic: "indexing", severity: "improvement", title: "A secure page loads a file that is not secure", why: "Browsers can block those pictures and scripts.", how: "Load the file from the secure address.", fixability: "mechanical" },
  { id: "file.robots-missing", topic: "files", severity: "improvement", title: "The site has no crawler instructions", why: "That file tells search tools which addresses they may read.", how: "Add the instructions file at the start of the site.", fixability: "manual" },
  { id: "file.sitemap-missing", topic: "files", severity: "improvement", title: "The site has no page list for search engines", why: "A page list tells search engines which pages you want found.", how: "Add a page list and mention it in the crawler instructions.", fixability: "manual" },
  { id: "file.llms-missing", topic: "files", severity: "improvement", title: "The site has no guide for AI tools", why: "Some AI tools look for a plain-text guide. It is a file, not a page.", how: "Add that guide at the start of the site if you want one.", fixability: "manual" },
  { id: "sitemap.not-linked", topic: "files", severity: "improvement", title: "A listed page has no link to it", why: "The page list includes a page, but no checked page links to it.", how: "Link to that page from a related page, or take it off the list.", fixability: "manual" },
  { id: "sitemap.url-broken", topic: "files", severity: "attention", title: "A listed page does not open", why: "The page list is offering a page that does not load.", how: "Fix that address or take it off the list.", fixability: "manual" },
  { id: "performance.slow", topic: "speed", severity: "improvement", title: "A page was slow to respond", why: "A slow first response makes the page feel broken.", how: "Make the site send the page sooner.", fixability: "manual" },
  { id: "pagespeed.lcp-poor", topic: "speed", severity: "improvement", title: "The main part of the page is slow to appear", why: "On a phone, the largest part of the page takes more than 4 seconds.", how: "Make the first picture smaller and include it in the page.", fixability: "manual" },
  { id: "pagespeed.inp-poor", topic: "speed", severity: "improvement", title: "The page is slow to respond to a tap", why: "A wait of more than half a second makes buttons feel stuck.", how: "Reduce the extra scripts that run before the page can respond.", fixability: "manual" },
  { id: "pagespeed.cls-poor", topic: "speed", severity: "improvement", title: "The page shifts while it loads", why: "Text and buttons move as pictures arrive.", how: "Give each picture its width and height so the page stays still.", fixability: "mechanical" },
  { id: "pagespeed.tbt-poor", topic: "speed", severity: "improvement", title: "Scripts hold the page up for too long", why: "The page waits too long before it can respond to a tap.", how: "Shorten those scripts, or let them run after the page is ready.", fixability: "manual" },
  { id: "pagespeed.performance-poor", topic: "speed", severity: "improvement", title: "The phone speed result is low", why: "The phone speed score is below 50.", how: "Start with the largest picture and the scripts that hold the page up.", fixability: "manual" },
  { id: "render.title-js-only", topic: "indexing", severity: "attention", title: "The title only appears after a script runs", why: "A search tool that does not run scripts will not see the title or the main heading.", how: "Put the title and the main heading in the page itself.", fixability: "mechanical" },
  { id: "render.links-js-only", topic: "indexing", severity: "improvement", title: "Links only appear after a script runs", why: "Pages linked only from a script can be missed.", how: "Write the important links in the page itself.", fixability: "mechanical" },
  { id: "render.content-missing-in-html", topic: "indexing", severity: "improvement", title: "The page text only appears after a script runs", why: "The page file has almost no words until a script adds them.", how: "Put the main text in the page itself.", fixability: "mechanical" },
  { id: "page.orphan", topic: "indexing", severity: "improvement", title: "A page has no links to it", why: "People can miss a page that is only in the page list, with no link from another page.", how: "Link to it from a related page, or remove it if it should stay private.", fixability: "manual" },
  { id: "page.soft-404", topic: "indexing", severity: "attention", title: "A missing page looks like a normal page", why: "Search engines may treat an error as if it were a real page.", how: "Show a real missing-page message for addresses that do not exist.", fixability: "manual" },
  { id: "site.no-custom-404", topic: "files", severity: "improvement", title: "Unknown addresses have no helpful missing page", why: "A bare error is harder to leave than a page that offers a way back.", how: "Add a missing page that says the address was not found and links back to the site.", fixability: "manual" },
  { id: "content.near-duplicate", topic: "headings", severity: "improvement", title: "Two pages repeat almost the same text", why: "Near copies compete with each other in search.", how: "Rewrite one page so it covers a different subject, or send one address to the other.", fixability: "manual" },
  { id: "image.missing-dimensions", topic: "images", severity: "improvement", title: "An image does not say how wide or tall it is", why: "The page can jump when the image arrives.", how: "Set the picture's real width and height.", fixability: "mechanical" },
  { id: "site.favicon-missing", topic: "files", severity: "improvement", title: "The site has no small icon", why: "Browsers show a blank icon in tabs and bookmarks.", how: "Add a small site icon and use it on the pages.", fixability: "manual" },
  { id: "site.redirect-inconsistent", topic: "indexing", severity: "attention", title: "The site does not always settle on one address", why: "The site can look like two copies if the secure address and the www address do not agree.", how: "Send every version of the address to the same preferred one, and keep it there.", fixability: "manual" },
];

const byId = new Map(RULES.map((rule) => [rule.id, rule]));

export function ruleCopy(id: string): RuleCopy | null {
  return byId.get(id) ?? null;
}

export const TOPIC_LABEL: Record<Topic, string> = {
  titles: "Titles and descriptions",
  headings: "Headings and links",
  social: "Social sharing",
  structured: "Richer search results",
  images: "Images",
  indexing: "How pages are found",
  speed: "Speed",
  files: "Site files",
};
