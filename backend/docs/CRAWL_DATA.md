# Crawl data dictionary

Schema version 2. A document with no `schemaVersion` is a version 1 run: the page row still has `extract`, and the access layer fills title, description, and headings from it. Version 1 runs do not have content, link, or image rows.

Crawler version on a version 2 run is `2.0.0`.

Stored page text is untrusted. The API renders it as text, and AI prompts place it between `DATA_START` and `DATA_END`.

## Caps

| What | Cap |
| --- | --- |
| Main text per page | 60,000 characters, then `textTruncated` |
| Headings, links, images per page | 80, 200, 80 |
| JSON-LD stored JSON | 4,000 characters, 5 blocks |
| Evidence snippet | 180 characters |
| robots.txt and llms.txt | 20,000 characters each |
| Same-host stylesheets | 6 files, 100,000 characters read, body not stored |
| External link HEAD checks | 20 per crawl (`externalHeadCap`) |
| Image HEAD checks | 40 per crawl (`imageHeadCap`) |
| Stored text per run | 25 MB, then later pages store an empty text and `text-budget` |
| Full runs kept | 10 (`settings.crawlRetention`, default 10) |

Older runs keep the run row, counts, and findings. Content, links, and images are removed and the run is marked `pruned`. The audit log records the counts that were removed.

## Collections

### crawl_runs

One row per crawl. Fields used by the UI stay as they were: `runId`, `targetId`, `siteUrl`, `status`, `counts`, `comparison`, `files`, `message`. Version 2 adds `schemaVersion`, `crawlerVersion`, and `pruned`.

Index: `{ targetId, startedAt }`.

Read by the crawl page, comparison, and `getRun`.

### crawl_pages

The existing page row (requested URL, final URL, fold key, status, extract, depth, redirects). Version 2 rows also carry `schemaVersion`. This is the row the current audit table reads.

Indexes: `{ runId, foldKey }`, `{ runId, pageType }`.

### crawl_content

One row per page. The extracted main text, `textBytes`, `textTruncated`, `contentHash`, `simhash`, `summary`, `keywords`, headings, facts, layout, and the rest of the PageRecord except the link and image arrays.

Index: `{ runId, foldKey }`.

Read by `getContent`, `findSimilarPages`, `buildAiContext`, the studios, and claim checks.

### crawl_links

One row per anchor: `from`, `to`, `anchor`, `rel`, `location`, `internal`, `targetFoldKey`, `targetStatus`.

Indexes: `{ runId, from }`, `{ runId, to }`.

Read by `getLinks` and the page details drawer.

### crawl_images

One row per image: resolved URL, alt state, width, height, srcset, loading, format, bytes, `inChrome`.

Index: `{ runId, pageFoldKey }`.

Read by `getImages` and the image dimension rule.

### crawl_site

One SiteRecord per run: robots lines and capped text, sitemap counts, capped llms.txt, 404 probe, redirect labels, favicon, CSS class names, custom properties, container widths, external CSS hosts (not the CSS body), link-graph stats, topic list, page-type inventory, duplicate clusters, facts found on pages, and crawl health.

Index: `{ runId, targetId }`.

Read by `getSiteRecord`, `getFacts`, `getTopicCoverage`, the JSON export, and `buildAiContext`.

### crawl_clusters

Duplicate groups by title, description, H1, or content similarity. Alias pages share a fold key, so they are not a pair.

Index: `{ runId }`.

Read by `getDuplicateClusters`.

### crawl_findings

Existing finding fields plus `fixability`, `locator` (`element`, `attribute`, `where`), `current`, and `identityKey`. Titles, why, and how still come from the rule registry.

Indexes: `{ runId, ruleId }`, `{ runId, foldKey }`.

Read by the audit page, the fix engine, and `getFindingsForPage`.

## Access layer

`backend/src/crawl/site-data.ts`

| Function | Reads |
| --- | --- |
| `getRun` | crawl_runs for one target |
| `getSiteRecord` | crawl_site |
| `getPage` | crawl_pages plus crawl_content, version 1 extract if needed |
| `listPages` | crawl_pages, paged |
| `getFindings` / `getFindingsForPage` | crawl_findings |
| `getLinks` | crawl_links |
| `getImages` | crawl_images |
| `getContent` | crawl_content, or headings on a version 1 page |
| `findSimilarPages` | crawl_content simhash |
| `getDuplicateClusters` | crawl_clusters |
| `getFacts` | crawl_site facts |
| `getTopicCoverage` | crawl_site topics |
| `getPageModel` | the join above plus site_scans. A missing or old scan is reported. The file mapping is not guessed. |
| `buildStoredContext` | the same rows, passed to `buildAiContext` |

`buildAiContext` in `backend/src/crawl/ai-context.ts` truncates in a fixed order, labels every block with the run id and date, and wraps page text in `DATA_START` / `DATA_END`.

Consumers: fix drafting (`findingsFor`, `latestPages`, title and description prompts), repo scan URL list, blog and new-page studios, claim checks, and Explain this report.

## Rules added in version 2

`page.orphan`, `page.soft-404`, `site.no-custom-404`, `content.near-duplicate`, `image.missing-dimensions`, `site.favicon-missing`, `site.redirect-inconsistent`.

`page.deep` was already in the registry and still uses click depth.

## JSON export

`GET /api/crawls/export?kind=json` adds `schema: "crawl-export-2"`, `schemaVersion`, and `site`. Page text is not inlined in that file. `GET /api/crawls/page` returns one joined page.
