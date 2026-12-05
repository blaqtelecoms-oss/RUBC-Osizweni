# Supabase

The library's backend lives in the app's Supabase project.

- `migrations/20261205120000_ccel_library.sql` creates `ccel_library_books` and
  `book_reading_progress`, enables RLS, migrates the church's existing uploads and
  seeds the first curated CCEL classics.
- `migrations/20261205140000_ccel_book_sections.sql` adds `ccel_book_sections`
  (one row per chapter, readable by signed-in members). CCEL answers the Edge
  Function with HTTP 403 (its "Establishing a secure connection" challenge), so
  the reader no longer depends on live fetches: `fetch-ccel-section` serves a
  stored section first and writes every live chapter it does fetch back here.
- `scripts/sync-ccel-sections.mjs` pre-populates `ccel_book_sections` for curated
  works, fetching ccel.org directly and storing the sanitized text. Run it for one
  work or for every featured one:

  ```bash
  SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
    node supabase/scripts/sync-ccel-sections.mjs --book=spurgeon/grace
  ```

  Sections already stored are skipped (`--force` re-fetches them).
- `scripts/sync-ccel-catalogue.mjs` fills `ccel_library_books` with the whole CCEL
  catalogue (about 1,300 works) read from CCEL's author index. It is additive and
  safe to re-run; church uploads and hand-written descriptions are never touched.
  Categories are the era of each work, taken from the author's dates.
- `functions/fetch-ccel-section/index.js` is the CORS-safe CCEL section fetcher.
  It keeps only the reading pane of a page and, when that page is just a chapter
  heading (or fails), falls back to the work's ThML source so the chapter still
  reads. Works larger than 4 MB are skipped by that fallback: the reader shows
  their sub-sections instead of one enormous page. Requests carry a normal
  browser `User-Agent`, `Accept` and `Accept-Language`, because CCEL blocks
  obvious bots; when every upstream request fails, the 502 message lists each
  URL with CCEL's HTTP status and the first 150 characters of its response body,
  so a 403, 429 or 404 is visible instead of a bare "no readable text".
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
