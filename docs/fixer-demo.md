# Fixer demo

Offline fixture: `backend/test/fixtures/site`. No network and no secrets. index.html line endings: CRLF.

## Fixers

| Rule | Kind |
| --- | --- |
| title.missing | text (AI-assisted) |
| title.empty | text (AI-assisted) |
| title.duplicate | text (AI-assisted) |
| title.too-long | text (AI-assisted) |
| title.too-short | text (AI-assisted) |
| description.missing | text (AI-assisted) |
| description.empty | text (AI-assisted) |
| description.duplicate | text (AI-assisted) |
| description.too-long | text (AI-assisted) |
| description.too-short | text (AI-assisted) |
| heading.missing-h1 | manual |
| heading.multiple-h1 | manual |
| heading.duplicate-h1 | manual |
| heading.skipped-level | manual |
| canonical.missing | mechanical |
| canonical.elsewhere | mechanical |
| canonical.points-to-error | manual |
| canonical.points-to-redirect | manual |
| url.alias | manual |
| og.missing | mechanical |
| twitter.missing | mechanical |
| structured-data.missing | mechanical |
| structured-data.invalid | manual |
| link.broken | manual |
| link.empty-anchor | manual |
| link.generic-anchor | manual |
| link.redirect | manual |
| redirect.chain | manual |
| redirect.off-host | manual |
| image.alt-missing | manual text, no AI |
| image.oversized | manual |
| viewport.missing | mechanical |
| language.missing | mechanical |
| indexability.noindex | manual |
| https.not-enforced | manual |
| hreflang.invalid-code | manual |
| hreflang.missing-self | manual |
| content.thin | manual |
| page.deep | manual |
| mixed.http-asset | manual |
| file.robots-missing | manual |
| file.sitemap-missing | manual |
| file.llms-missing | manual |
| sitemap.not-linked | manual |
| sitemap.url-broken | manual |
| performance.slow | manual |
| pagespeed.lcp-poor | manual |
| pagespeed.inp-poor | manual |
| pagespeed.cls-poor | manual |
| pagespeed.tbt-poor | manual |
| pagespeed.performance-poor | manual |
| render.title-js-only | manual |
| render.links-js-only | manual |
| render.content-missing-in-html | manual |

## Rules with no fixer in this phase

| Rule | Reason |
| --- | --- |
| heading.missing-h1 | Fix manually. Add one H1 heading at the top of the page. |
| heading.multiple-h1 | Fix manually. Keep a single H1 and use H2 for the sections under it. |
| heading.duplicate-h1 | Fix manually. Use a heading that belongs to that page only. |
| heading.skipped-level | Fix manually. Use the next heading level instead of jumping ahead. |
| canonical.points-to-error | Fix manually. Point the canonical tag at an address that returns the page. |
| canonical.points-to-redirect | Fix manually. Point the canonical tag at the address that loads the page. |
| url.alias | Fix manually. Keep one address, and redirect the others to it. |
| structured-data.invalid | Fix manually. Fix the JSON-LD block so it is valid JSON. |
| link.broken | Fix manually. Point the link at a page that exists, or remove it. |
| link.empty-anchor | Fix manually. Add text inside the link, or an image alt that names the destination. |
| link.generic-anchor | Fix manually. Name the link with the page or action it opens. |
| link.redirect | Fix manually. Point the link at the final address. |
| redirect.chain | Fix manually. Redirect the first address straight to the final page. |
| redirect.off-host | Fix manually. Confirm that the redirect is intentional. |
| image.oversized | Fix manually. Save a smaller copy of the image and use that. |
| indexability.noindex | Fix manually. Remove noindex if this page should appear in search. |
| https.not-enforced | Fix manually. Redirect HTTP to HTTPS with a 301 or 308 response. |
| hreflang.invalid-code | Fix manually. Use a code such as en or en-US, or x-default. |
| hreflang.missing-self | Fix manually. Add an hreflang link whose address is this page. |
| content.thin | Fix manually. Add the explanation in the HTML, not only in an image or a script. |
| page.deep | Fix manually. Link to it from a page closer to the home page. |
| mixed.http-asset | Fix manually. Load the file over HTTPS. |
| file.robots-missing | Fix manually. Add a robots.txt file at the root of the site. |
| file.sitemap-missing | Fix manually. Add a sitemap.xml file and mention it in robots.txt. |
| file.llms-missing | Fix manually. Add an llms.txt file at the root of the site if you want one. |
| sitemap.not-linked | Fix manually. Link to that page from a relevant page, or remove it from the sitemap. |
| sitemap.url-broken | Fix manually. Fix that address or remove it from the sitemap. |
| performance.slow | Fix manually. Reduce the work the server does before it sends the page. |
| pagespeed.lcp-poor | Fix manually. Make the first image smaller and load it in the HTML. |
| pagespeed.inp-poor | Fix manually. Reduce the JavaScript that runs before the page can respond. |
| pagespeed.cls-poor | Fix manually. Set width and height on images so the layout stays still. |
| pagespeed.tbt-poor | Fix manually. Shorten or defer the scripts in the page. |
| pagespeed.performance-poor | Fix manually. Start with the largest image and the scripts that block the page. |
| render.title-js-only | Fix manually. Put the title and the H1 in the HTML file. |
| render.links-js-only | Fix manually. Write the important links in the HTML. |
| render.content-missing-in-html | Fix manually. Put the main text in the HTML file. |

## Before and after

### title.missing

```diff
--- index.html
+++ index.html
+  <title>Bucks Home Value</title>
```

Validation: passed
Warnings: none

### title.empty

```diff
--- index.html
+++ index.html
+  <title>Bucks Home Value</title>
-  <title></title>
```

Validation: passed
Warnings: none

### title.duplicate

```diff
--- about/index.html
+++ about/index.html
+  <title>About Bucks Home Value</title>
-  <title>Home</title>
```

Validation: passed
Warnings: none

### title.too-long

```diff
--- index.html
+++ index.html
+  <title>Bucks Home Value</title>
-  <title>Home Home Home Home Home Home Home Home Home Home Home Home Home Home Home Home Home Home Home Home</title>
```

Validation: passed
Warnings: none

### title.too-short

```diff
--- index.html
+++ index.html
+  <title>Bucks Home Value</title>
-  <title>Hi</title>
```

Validation: passed
Warnings: none

### description.missing

```diff
--- index.html
+++ index.html
+  <meta name="description" content="Bucks Home Value helps home owners.">
```

Validation: passed
Warnings: none

### description.empty

```diff
--- index.html
+++ index.html
+  <meta name="description" content="Bucks Home Value helps home owners.">
-  <meta name="description" content="">
```

Validation: passed
Warnings: none

### description.duplicate

```diff
--- index.html
+++ index.html
+  <meta name="description" content="Notes from Bucks Home Value.">
-  <meta name="description" content="Bucks Home Value helps home owners.">
```

Validation: passed
Warnings: none

### description.too-long

```diff
--- index.html
+++ index.html
+  <meta name="description" content="Bucks Home Value helps home owners.">
-  <meta name="description" content="Bucks Home Value Bucks Home Value Bucks Home Value Bucks Home Value Bucks Home Value Bucks Home Value Bucks Home Value Bucks Home Value Bucks Home Value Bucks Home Value Bucks Home Value Bucks Home Value">
```

Validation: passed
Warnings: none

### description.too-short

```diff
--- index.html
+++ index.html
+  <meta name="description" content="Bucks Home Value helps home owners.">
-  <meta name="description" content="Hi">
```

Validation: passed
Warnings: none

### image.alt-missing

```diff
--- index.html
+++ index.html
+  <img src="/house.jpg" alt="Front of a house">
-  <img src="/house.jpg">
```

Validation: passed
Warnings: none

### og.missing

```diff
--- share.html
+++ share.html
+  <meta property="og:title" content="Bucks Home Value">
+<meta property="og:description" content="Bucks Home Value helps home owners.">
+<meta property="og:image" content="https://example.com/house.jpg">
```

Validation: passed
Warnings: none

### twitter.missing

```diff
--- share.html
+++ share.html
+  <meta name="twitter:card" content="summary">
```

Validation: passed
Warnings: none

### canonical.missing

```diff
--- index.html
+++ index.html
+  <link rel="canonical" href="https://example.com/">
```

Validation: passed
Warnings: none

### canonical.elsewhere

```diff
--- index.html
+++ index.html
+  <link rel="canonical" href="https://example.com/">
-  <link rel="canonical" href="https://example.com/index.html">
```

Validation: passed
Warnings: The canonical tag already points somewhere else. Confirm this only if the preferred address is the one you want indexed.

### viewport.missing

```diff
--- index.html
+++ index.html
+  <meta name="viewport" content="width=device-width, initial-scale=1">
```

Validation: passed
Warnings: none

### language.missing

```diff
--- index.html
+++ index.html
+<html lang="en">
-<html>
```

Validation: passed
Warnings: none

### structured-data.missing

```diff
--- about/index.html
+++ about/index.html
+  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Bucks Home Value","url":"https://example.com"},{"@type":"WebSite","name":"Bucks Home Value","url":"https://example.com"}]}</script>
```

Validation: passed
Warnings: none

