import assert from "node:assert/strict";
import test from "node:test";

import { extraFindings, imageDimensionFindings } from "../src/assemble";
import { captureHtml, hamming, TEXT_CAP } from "../src/capture";

const page = "https://example.com/about";

function html(body: string, head = ""): string {
  return `<html lang="en"><head><title>Example Cafe</title>${head}</head><body><header><nav>Home Menu</nav></header>${body}<footer>Footer hours</footer></body></html>`;
}

test("capture keeps the main text and drops chrome, secrets, and form values", () => {
  const source = html(`<main><h1>About the cafe</h1><p>We serve breakfast at 12 Oak Street.</p><p>Call 215-555-0100 or email hello@example.com.</p><a href="/contact">Get a quote</a><a href="https://example.com/secret?token=abc">Hidden</a><img src="/cup.jpg" alt="" width="10" height="10"><form action="/send" method="post"><input name="email" type="email" value="private@example.com"><input name="password" type="password" value="secret-value"></form><script type="application/ld+json">{"@type":"Cafe","name":"Example Cafe"}</script><script type="application/ld+json">{bad}</script></main>`, `<meta name="description" content="A neighborhood cafe."><meta name="robots" content="index"><meta name="viewport" content="width=device-width"><link rel="canonical" href="https://example.com/about"><link rel="icon" href="/favicon.ico"><meta property="og:title" content="Example Cafe"><meta name="twitter:card" content="summary">`);
  const captured = captureHtml(source, transport());
  assert.equal(captured.page.text.includes("Home Menu"), false);
  assert.equal(captured.page.text.includes("Footer hours"), false);
  assert.equal(captured.page.text.includes("breakfast"), true);
  assert.equal(JSON.stringify(captured).includes("secret-value"), false);
  assert.equal(JSON.stringify(captured).includes("private@example.com"), false);
  assert.equal(JSON.stringify(captured).includes("token=abc"), false);
  assert.equal(captured.page.facts.some((fact) => fact.kind === "phone" && fact.status === "found on page"), true);
  assert.equal(captured.page.facts.some((fact) => fact.kind === "email"), true);
  assert.equal(captured.page.facts.some((fact) => fact.kind === "address"), true);
  assert.equal(captured.page.facts.some((fact) => fact.kind === "businessName" && fact.value === "Example Cafe"), true);
  assert.equal(captured.page.jsonLd[0]?.valid, true);
  assert.equal(captured.page.jsonLd[1]?.valid, false);
  assert.equal(captured.page.forms[0]?.fields.some((field) => field.name === "password"), false);
  assert.equal(captured.page.favicon !== null, true);
  assert.equal(captured.links.some((link) => link.anchor === "Get a quote"), true);
  assert.equal(captured.images[0]?.altState, "empty");
  assert.equal(captured.images[0]?.width, "10");
});

test("long text is capped and flagged", () => {
  const captured = captureHtml(html(`<main><p>${"word ".repeat(TEXT_CAP)}</p></main>`), transport());
  assert.equal(captured.page.text.length <= TEXT_CAP, true);
  assert.equal(captured.page.textTruncated, true);
  assert.equal(captured.page.truncatedFlags.includes("text"), true);
});

test("alias pairs are not near-duplicates and a real near-copy is", () => {
  const shared = `The cafe serves breakfast lunch and dinner to neighbors who walk from the station every weekday morning and stay for coffee.`;
  const left = captureHtml(html(`<main><h1>Breakfast</h1><p>${shared}</p></main>`), transport("https://example.com/breakfast")).page;
  const alias = { ...left, foldKey: left.foldKey, finalUrl: "https://example.com/breakfast/index.html" };
  const near = captureHtml(html(`<main><h1>Morning</h1><p>${shared} The room is quiet.</p></main>`), transport("https://example.com/morning")).page;
  const other = captureHtml(html(`<main><h1>Parking</h1><p>The garage is two blocks north and it closes at midnight after the last train leaves the city station.</p></main>`), transport("https://example.com/parking")).page;
  const findings = extraFindings([left, alias, near, other], new Map(), { custom404: true, unknownStatus: 404, favicon: true, httpToHttps: "redirects", wwwPolicy: "redirects" });
  assert.equal(findings.some((finding) => finding.ruleId === "content.near-duplicate" && finding.current?.other === alias.foldKey), false);
  assert.equal(hamming(left.simhash, near.simhash) < hamming(left.simhash, other.simhash), true);
});

test("new rules pass and fail on the intended pages", () => {
  const orphan = captureHtml(html("<main><h1>Old specials from last year stay listed for guests who already know the way.</h1></main>"), transport("https://example.com/specials")).page;
  orphan.sitemap = true;
  orphan.depth = 2;
  const linked = captureHtml(html("<main><h1>Menu</h1><p>The menu lists breakfast plates and lunch plates for the weekday crowd.</p></main>"), transport("https://example.com/menu")).page;
  linked.sitemap = true;
  linked.depth = 1;
  const soft = captureHtml(html("<main><h1>404 Page not found</h1><p>Missing.</p></main>"), { ...transport("https://example.com/missing"), status: 200 }).page;
  const inbound = new Map([[linked.foldKey, 2]]);
  const failed = extraFindings([orphan, linked, soft], inbound, { custom404: false, unknownStatus: 200, favicon: false, httpToHttps: "inconsistent", wwwPolicy: "redirects" });
  for (const id of ["page.orphan", "page.soft-404", "site.no-custom-404", "site.favicon-missing", "site.redirect-inconsistent"]) {
    assert.equal(failed.some((finding) => finding.ruleId === id), true, id);
  }
  assert.equal(failed.some((finding) => finding.ruleId === "page.orphan" && finding.foldKey === linked.foldKey), false);
  const clean = extraFindings([linked], inbound, { custom404: true, unknownStatus: 404, favicon: true, httpToHttps: "redirects", wwwPolicy: "redirects" });
  assert.equal(clean.length, 0);
  const images = imageDimensionFindings([{ foldKey: linked.foldKey, finalUrl: linked.finalUrl, images: [{ resolvedUrl: "https://example.com/a.jpg", width: null, height: null, alt: "Plate" }] }]);
  assert.equal(images[0]?.ruleId, "image.missing-dimensions");
  assert.equal(imageDimensionFindings([{ foldKey: linked.foldKey, finalUrl: linked.finalUrl, images: [{ resolvedUrl: "https://example.com/a.jpg", width: "10", height: "10", alt: "Plate" }] }]).length, 0);
});

function transport(url = page) {
  return {
    foldKey: url.replace("https://example.com", "").replace(/\/$/, "") || "/",
    requestedUrl: url,
    finalUrl: url,
    status: 200,
    contentType: "text/html",
    bytes: 100,
    elapsedMs: 20,
    ttfbMs: 10,
    encoding: null,
    headers: { "cache-control": "no-store" },
    redirectChain: [],
    depth: 1,
  };
}
