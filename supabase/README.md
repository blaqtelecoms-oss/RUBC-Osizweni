# Supabase

Authentication, application data and file storage use the app's Supabase project.
The browser uses Supabase Auth sessions and the Supabase client; server functions
verify the caller's access token and use caller-scoped Supabase clients for
authentication. Administrative operations use the service-role client only after
the server handler verifies the user's admin role.

Configure these environment variables in the local environment and the current
app host:

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (or
  `VITE_SUPABASE_PUBLISHABLE_KEY`) for browser auth/data access.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` for
  server-side Supabase operations. Never expose the service-role key to the browser.

Supabase Auth handles password sign-in, Google OAuth, password recovery, TOTP
authenticator factors and optional phone factors. Add the deployed `/mfa` URL to
Supabase Auth's allowed redirect URLs, configure Google in the Supabase Auth
provider settings, and configure an SMS provider before enabling phone MFA.
Remembered-device bypass is not supported by this Supabase MFA flow.

- `migrations/20261205120000_ccel_library.sql` creates `ccel_library_books` and
  `book_reading_progress`, enables RLS, migrates the church's existing uploads and
  seeds the first curated CCEL classics.
- `migrations/20261205140000_ccel_book_sections.sql` adds `ccel_book_sections`
  (one row per chapter, readable by signed-in members). CCEL answers the Edge
  Function with HTTP 403 (its "Establishing a secure connection" challenge), so
  the reader no longer depends on live fetches: `fetch-ccel-section` serves a
  stored section first and writes every live chapter it does fetch back here.
- `scripts/sync-ccel-sections.mjs` pre-populates `ccel_book_sections` for featured
  works and popular classics (including Imitation of Christ, Confessions, Pilgrim's
  Progress, Brother Lawrence, Spurgeon, Andrew Murray, Calvin and Matthew Henry).
  It first tries a complete ThML/XML or plain-text work file, maps its divisions
  to the catalogue's section slugs, then falls back to individual HTML pages for
  sections missing from that file:

  ```bash
  SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<service-role-key> node supabase/scripts/sync-ccel-sections.mjs --book=kempis/imitation --batch-size=5
  ```

  Sections already stored are skipped (`--force` re-fetches them). Large works can
  be synced in windows with `--section-offset` and `--batch-size`; advance the
  offset by the batch size to continue. Re-running the same window skips successful
  sections and retries failures. CCEL 429/5xx responses are retried with
  `Retry-After` or exponential backoff; `--delay-ms` controls the spacing between
  requests (default 1200 ms).
  If CCEL blocks the cloud runner, run that same one-line command from a local
  machine on a network CCEL permits. `CCEL_BASE_URL` can point to an HTTPS origin
  for a mirror you operate or are authorized to use (configure it for both the
  sync process and Edge Function); proxy routing and browser header impersonation
  are intentionally not supported.
- `scripts/sync-ccel-catalogue.mjs` fills `ccel_library_books` with the whole CCEL
  catalogue (about 1,300 works) read from CCEL's author index. It is additive and
  safe to re-run; church uploads and hand-written descriptions are never touched.
  Categories are the era of each work, taken from the author's dates.
- `functions/fetch-ccel-section/index.js` is the CORS-safe CCEL section fetcher.
  It keeps only the reading pane of a page and, when that page is just a chapter
  heading (or fails), falls back to the work's ThML source so the chapter still
  reads. Works larger than 4 MB are skipped by that fallback: the reader shows
  their sub-sections instead of one enormous page. Requests carry a normal
  transparent application `User-Agent`, `Accept` and `Accept-Language`; when
  every upstream request fails, the 502 message lists each
  URL with CCEL's HTTP status and the first 150 characters of its response body,
  so a 403, 429 or 404 is visible instead of a bare "no readable text". A 403 also
  reports how many sections of that work are cached and suggests trying another
  cached section or returning later.
- `functions/ccel-work/index.js` returns a work's table of contents, so any
  catalogue work opens in the reader without a stored section list.

Both functions are deployed with `verify_jwt = false` because CCEL content is public.

Deploy a function after changing it:

```bash
curl -X POST "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_REF/functions/deploy?slug=ccel-work" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "content-type: multipart/form-data" \
  --form 'metadata={ "entrypoint_path": "index.js", "name": "ccel-work", "verify_jwt": false }' \
  --form "file=@supabase/functions/ccel-work/index.js"
```

The catalogue's section slugs come from CCEL's own `{work}.toc.html` pages, so every
slug is a real CCEL section. The reader fetches sections from
`https://www.ccel.org/ccel/{author_slug}/{work_slug}/{section_slug}.html?html=true`.

## The Study Bible

The Study Bible reads the King James text and its commentary straight from the
Free Use Bible API (`https://bible.helloao.org`), which is public and CORS-open:
no Supabase table, function or key is involved.
