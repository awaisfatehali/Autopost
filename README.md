# AutoPost AI

Private workspace for one client site. The website and the API are separate folders so each one can be deployed on its own.

- `frontend` is the Next.js website. The browser talks only to this origin.
- `backend` is the Express API. It owns MongoDB, sessions, the profile, jobs, and AI.
- `seo` is the crawler. Start it from this folder. It reads one static HTML, CSS, and JavaScript site and writes the audit. The API only queues the crawl and stores the result.

Phase 1 adds the crawler and the audit page. It does not write a PDF, open a GitHub pull request, or call a model.

## Run locally

1. Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`.
2. Set the same `BFF_SHARED_SECRET` (at least 16 characters) in both files. On the backend, also set `MONGODB_URI`, `SESSION_SECRET` (at least 32 characters), and `APP_ORIGIN` to the website origin (`http://127.0.0.1:3200` locally). Add `OPENAI_API_KEY`, `OPENAI_FAST_MODEL`, `OPENAI_WRITER_MODEL`, and `OPENAI_RESEARCH_MODEL` when you want to test the model.

If the `mongodb+srv://` DNS lookup times out, use the standard `mongodb://` connection string from Atlas (Connect, Drivers, Node.js 2.2.12 or later), change the DNS servers to `1.1.1.1` and `8.8.8.8`, or use a local MongoDB for development.

3. Install and check each folder:

```text
cd backend
npm install
npm test
npm run typecheck
npm run doctor

cd ../frontend
npm install
npm run typecheck

cd ../seo
npm install
npm test
npm run typecheck
```

4. Create the admin from `backend`. The password is typed, not stored in `.env`:

```text
npm run admin:create
```

5. Start three processes, each in its own terminal:

```text
cd backend
npm run dev

cd ../seo
npm run worker

cd ../frontend
npm run dev
```

Open `http://127.0.0.1:3200`. The API listens on `http://127.0.0.1:4000`.

Save the client profile, then start the crawler from `seo` and use Crawl and audit. The crawl reads the site URL from that profile. `PAGESPEED_API_KEY` is optional. `CRAWL_ALLOW_LOOPBACK=true` is ignored when `NODE_ENV` is production.

The session cookie is set by the website. It is `Secure` in production. On local HTTP it is left unset so the browser will store it.

## Deploy

Create two Vercel projects from this repo.

1. Website. Set the Root Directory to `frontend`. Environment: `BACKEND_URL` (the API origin, no path) and `BFF_SHARED_SECRET` (at least 16 characters, same value as the API).
2. API. Leave the Root Directory as the repository root. This uses the root `vercel.json`. Environment: everything in `backend/.env.example`, including `MONGODB_URI`, `SESSION_SECRET` (at least 32 characters), `BFF_SHARED_SECRET`, `CRON_SECRET` (at least 16 characters), and `APP_ORIGIN`. `APP_ORIGIN` is the website origin only, such as `https://your-site.vercel.app`, with no path and no trailing slash. Atlas must allow connections from anywhere, because Vercel does not use a fixed address.

The API schedule wakes the worker every 15 minutes. That wake publishes a social post after its saved time, and it writes a weekly blog after the saved day and time. It also runs a due crawl or draft. On the Hobby plan the wake can begin any time inside that 15-minute window. For a check every few minutes on this machine, keep `npm run worker` running from the `seo` folder. Social connect needs `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET` for the Page app, and `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET` for the Instagram app, on the API.

`GET /health` on the API does not require a session. Startup errors list variable names and never the values.
