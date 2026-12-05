# Supabase

The library's backend lives in the app's Supabase project.

- `migrations/20261205120000_ccel_library.sql` creates `ccel_library_books` and
  `book_reading_progress`, enables RLS, migrates the church's existing uploads and
  seeds the curated CCEL catalogue (with each work's table of contents).
- `functions/fetch-ccel-section/index.js` is the CORS-safe CCEL section fetcher.
  It is deployed with `verify_jwt = false` because CCEL content is public.

Deploy the function after changing it:

```bash
curl -X POST "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_REF/functions/deploy?slug=fetch-ccel-section" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "content-type: multipart/form-data" \
  --form 'metadata={ "entrypoint_path": "index.js", "name": "fetch-ccel-section", "verify_jwt": false }' \
  --form "file=@supabase/functions/fetch-ccel-section/index.js"
```

The curated catalogue was built from CCEL's own `{work}.toc.html` pages, so every
section slug in `sections` is a real CCEL section. The reader fetches sections from
`https://www.ccel.org/ccel/{author_slug}/{work_slug}/{section_slug}.html?html=true`.
