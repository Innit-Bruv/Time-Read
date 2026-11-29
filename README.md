# TimeRead

Save links and PDFs to a private library, then choose how much time you have. TimeRead offers one read you can finish or a stretch that ends at an author’s section break. Open an unread piece from the beginning or pick up from your saved place.

## Run locally

Start PostgreSQL with pgvector and Redis from the repository root.

```sh
docker compose up -d
```

In a terminal for the backend:

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
alembic upgrade head
uvicorn main:app --reload --port 8000
```

Run a Celery worker from the same backend environment to process queued URLs.

```sh
celery -A tasks.process_content worker --loglevel=info
```

In a terminal for the frontend:

```sh
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Set the same `INTERNAL_API_SECRET` in the frontend and backend, and set the frontend's `API_URL` to the backend origin. Use a strong secret and `ENV=production` in production. The owner opens a private link once per browser to access the library. The link signs an expiration timestamp using HMAC-SHA256 with the internal secret and the message `timeread:link:<expiry>`. The URL is `/access#<expiry>.<base64url-signature>`, with expiry in Unix seconds.

Open [the local demo](http://localhost:3000/demo) for sample content. Set `GEMINI_API_KEY` to enable semantic ranking for newly indexed reads and assisted natural-language query parsing.

## Capture and read

- Save a link from the home page or the library. The library also imports RSS/Atom feeds and accepts PDFs with selectable text. Browser uploads support files up to 4 MB. Public PDF links and direct backend uploads support up to 20 MiB.
- To install the extension, load `extension/` as an unpacked extension in Chrome or Edge. Set its API URL to the **frontend** origin and its capture token to the frontend's `CAPTURE_API_TOKEN`. Existing installations using `INTERNAL_API_SECRET` still work when a separate capture token is unset.
- On devices that support installed web share targets, share a link to TimeRead from a browser with private library access. On other devices, paste the link into TimeRead. Use **Open on another device** in the library to create a private link from any connected browser.
- The desk shows a pick as soon as it opens. Change the time to get a new fit, try another pick, or revisit an older save. **Almost done** surfaces a short piece of reading you’ve already started. Use **Save & exit** to pick up where you stopped. Private article reads require a connection.

## Verify

```sh
python -m pytest backend/tests -q
npm --prefix frontend run lint
npm --prefix frontend run build
```

The desk uses `GET /recommend/picks?time_budget=10`. `POST /recommend/auto-pack` and `POST /recommend` serve the optional pack builder. The browser API requires private library access, with capture tokens scoped to URL intake and processing status. FastAPI uses the internal bearer secret for application endpoints. `GET /health` is public.


## Briefings

Under **More ways to read**, enter a topic and choose **Brief me on this topic**. A briefing uses saved passages relevant to that topic and fits the selected time, up to ten minutes. Open a citation to see the quoted evidence and read the full source.

Set a working Gemini API key in the backend's `GEMINI_API_KEY`. **Brief me** then sends selected passages to Gemini. Gemini 3.8 Flash drafts takeaways, agreements, and differences. If drafting times out or Gemini returns a temporary server error, Flash-Lite retries the draft. TimeRead verifies that each quotation occurs in its source, and a separate Flash-Lite pass checks whether the source passages support each claim. If synthesis is unavailable, the edition shows original excerpts.

The public demo has two sample reads and the same time controls and reader as the private desk.
