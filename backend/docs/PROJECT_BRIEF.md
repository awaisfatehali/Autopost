# Project brief

Single-client SEO workspace for buckscountyhomevaluenow.com. One admin uses it. The site is static HTML, CSS, and JavaScript. Merging a pull request on GitHub is what publishes a change. This repository is Phase 0: foundation only. It does not crawl, render a PDF, write to GitHub, or draft pages.

## Decisions

1. One Next.js app and one Node worker share this repo and one MongoDB database. They do not import Autopost AI.
2. Nothing is published, merged, or posted from this app. Later phases open a pull request only after an explicit approval. The app never pushes to the default branch.
3. Secrets stay in server environment variables. The admin password is entered into `npm run admin:create` and is stored only as a bcrypt hash.
4. AI calls run on the server and the worker. The browser never sees the API key, the prompt body, or a raw model payload.
5. There is no SEO score and no invented search volume.
6. Background work uses one `jobs` collection. Phase 0 can run a `noop` job. Other job types are reserved.
7. The model for each task is chosen in Settings. Defaults live in `src/ai/constants.ts`. There is no fallback list of models.
8. Token counts and cost come from the OpenRouter Chat Completions `usage` object (`prompt_tokens`, `completion_tokens`, `cost`). A missing cost is stored as `unknown`. A present `0` is a known zero.
9. Social is a Coming soon page. Handles are stored on the client profile for a later studio.
10. The weekly schedule and its on/off switch are stored. The worker does not enqueue weekly crawls in this phase.
11. **Target identity.** The crawl target is the tuple site URL, repository owner, repository name, default branch, content root, and GitHub installation id. Those fields are written only when the profile is created or when the admin uses Change target. A normal save cannot change them. Each saved tuple has a `targetId`. Change target asks the admin to type the new site host, then writes a new `targetId`. Older crawl rows keep the previous id. A comparison may use an earlier crawl only when the `targetId` values are equal. If none match, there is no comparison. Two sites are never mixed.

## Roles

The only account in this phase is `admin`. The session carries a role so a later read-only `viewer` can be added without a second login system. A viewer may read. A viewer may not change the profile, settings, target, or jobs.

## Out of this phase

Crawler, PDF, GitHub pull requests, blog studio, new-page studio, weekly email, and social publishing.
