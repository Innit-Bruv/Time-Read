# TimeRead

Save links and PDFs to a private library, choose how much time you have, and read a pack that fits. TimeRead estimates at 200 words per minute, cuts excerpts at paragraph boundaries, and resumes from the furthest saved paragraph.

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

Set `ALLOWED_EMAIL` to the sole owner's address and generate a random `NEXTAUTH_SECRET`. Set `EMAIL_SERVER_PASSWORD` to a Resend API key and `EMAIL_FROM` to an address on its verified sending domain. Point both services at the same PostgreSQL database and set the same `INTERNAL_API_SECRET`. Use a strong value and `ENV=production` in production.

Open [the local demo](http://localhost:3000/demo) to try the time picker and reader with sample content before setting up email. The app works without a Gemini key. Set `GEMINI_API_KEY` to enable semantic ranking for newly indexed reads and assisted natural-language query parsing. Articles indexed with the previous embedding model use local topic ranking.

## Capture and read

- Save a link from the home page or the library. The library also imports RSS/Atom feeds and accepts PDFs with selectable text. Browser uploads support files up to 4 MB. Public PDF links and direct backend uploads support up to 20 MiB.
- To install the extension, load `extension/` as an unpacked extension in Chrome or Edge. Set its API URL to the **frontend** origin and its capture token to the frontend's `CAPTURE_API_TOKEN`. Existing installations using `INTERNAL_API_SECRET` still work when a separate capture token is unset.
- On devices that support installed web share targets, share a link to TimeRead and sign in if prompted. On other devices, paste the link into TimeRead.
- The reading desk offers **Brief + read**, **Brief only**, and **Read originals**. Pick a window or open a saved item from the shelf. Use **Save & exit** to pick up where you stopped. Private article reads require a connection.

## Verify

```sh
python -m pytest backend/tests -q
npm --prefix frontend run lint
npm --prefix frontend run build
```

The automatic plan is served by `POST /recommend/auto-pack`. `POST /recommend` lists candidates for a custom session. The browser API uses the signed-in owner's session, with capture-token access scoped to URL intake and processing status. FastAPI uses the internal bearer secret for all application endpoints. `GET /health` is public.


## Guided reading sessions

**Brief + read** uses one time budget for two steps. First you get a short briefing, capped at three minutes. TimeRead spends the remaining estimate on unread excerpts from up to two cited sources. The session plan shows both estimates and the original sources. Save your place and exit at any point.

**Brief only** uses the full window for catching up across the library. **Read originals** goes straight to a time-fitted pack, with the option to choose your own reads.

## Briefings

A briefing searches your unread library, retrieves passages from up to ten reads, and fits an edition into the selected time, up to ten minutes. **Brief me on other reads** rotates through different sources during the session. Open a citation to see the exact quoted evidence and read the full source.

Set a working Gemini API key in the backend's `GEMINI_API_KEY`. **Brief me** then sends selected passages to Gemini. Gemini 3.8 Flash drafts takeaways, agreements, and differences. If drafting times out or Gemini returns a temporary server error, Flash-Lite retries the draft. TimeRead verifies that each quotation occurs in its source, and a separate Flash-Lite pass checks whether the source passages support each claim. If synthesis is unavailable, the edition shows original excerpts.

The public demo walks through a sample briefing and a timed route into the original text.
