/**
 * Pre-populate `ccel_book_sections` with the text of curated CCEL works.
 *
 * CCEL blocks the Edge Function with HTTP 403 (its "Establishing a secure
 * connection" challenge), so the reader serves chapters from Supabase instead.
 * This script fetches a work's sections directly from ccel.org, sanitizes them
 * with the app's own sanitizer and stores them, which is what lets a curated
 * book open without CCEL being reachable at read time.
 *
 * Only `source = 'ccel'` books are touched; church uploads are never read or
 * written. Sections already stored are skipped unless --force is given.
 *
 * Usage (from the repository root, with the app's Supabase credentials):
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     node supabase/scripts/sync-ccel-sections.mjs
 *
 * Options:
 *   --book=<author_slug>/<work_slug>  only this work (repeatable)
 *   --all-featured                    every featured work (the default)
 *   --limit=<n>                       stop after n works
 *   --force                           re-fetch sections already stored
 */

/* global process, console, fetch, AbortSignal, setTimeout */

import { sanitizeCcelHtml } from "../../src/lib/ccelHtml.js";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const REQUEST_HEADERS = {
  "user-agent": USER_AGENT,
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
};
const THIN_TEXT = 400;
const DELAY_MS = 400;
const ERROR_PAGE =
  /Error\s*-\s*Christian Classics Ethereal Library|Something went wrong|VIEWNAME is \d+|page (?:could not be found|not found)|Establishing a secure connection/i;

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.");
  process.exit(1);
}

const REST = `${SUPABASE_URL}/rest/v1`;
const headers = {
  apikey: SERVICE_KEY,
  authorization: `Bearer ${SERVICE_KEY}`,
  "content-type": "application/json",
};

const args = process.argv.slice(2);
const books = args.filter((arg) => arg.startsWith("--book=")).map((arg) => arg.slice(7));
const force = args.includes("--force");
const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = limitArg ? Number(limitArg.slice(8)) : Infinity;

function textLength(html) {
  return String(html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().length;
}

/** Keep only the reading pane of a full CCEL page. */
function extractContent(html) {
  const source = String(html || "");
  const start = source.search(/<div[^>]*class="[^"]*\bbook-content\b[^"]*"/i);
  if (start < 0) return "";
  const after = source.slice(start);
  const end = after.search(/<table[^>]*class="[^"]*book_navbar/i);
  return end > 0 ? after.slice(0, end) : after;
}

async function fetchPage(url) {
  try {
    const response = await fetch(url, {
      headers: REQUEST_HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) return { status: response.status, text: "" };
    return { status: response.status, text: await response.text() };
  } catch (error) {
    return { status: 0, text: "", error: error?.message || String(error) };
  }
}

/** One section's clean HTML, or "" when CCEL has nothing readable. */
async function readSection(base, slug) {
  const fragment = await fetchPage(`${base}/${slug}.html?html=true`);
  if (fragment.text && !ERROR_PAGE.test(fragment.text)) {
    const html = sanitizeCcelHtml(fragment.text);
    if (textLength(html) >= THIN_TEXT) return html;
  }
  await new Promise((resolve) => setTimeout(resolve, DELAY_MS));

  const page = await fetchPage(`${base}/${slug}.html`);
  if (page.text && !ERROR_PAGE.test(page.text)) {
    const html = sanitizeCcelHtml(extractContent(page.text));
    if (textLength(html) >= THIN_TEXT) return html;
  }
  return "";
}

async function loadBooks() {
  if (books.length) {
    const filters = books
      .map((pair) => {
        const [author, work] = pair.split("/");
        return `and(author_slug.eq.${author},work_slug.eq.${work})`;
      })
      .join(",");
    const query = `${REST}/ccel_library_books?select=id,author_slug,work_slug,sections&source=eq.ccel&or=(${filters})`;
    const response = await fetch(query, { headers });
    if (!response.ok) throw new Error(`Could not read the catalogue (HTTP ${response.status}).`);
    return response.json();
  }
  const query = `${REST}/ccel_library_books?select=id,author_slug,work_slug,sections&source=eq.ccel&is_available=eq.true&is_featured=eq.true&order=title`;
  const response = await fetch(query, { headers });
  if (!response.ok) throw new Error(`Could not read the catalogue (HTTP ${response.status}).`);
  return response.json();
}

async function storedSlugs(bookId) {
  const response = await fetch(`${REST}/ccel_book_sections?select=section_slug&book_id=eq.${bookId}`, { headers });
  if (!response.ok) return new Set();
  const rows = await response.json();
  return new Set(rows.map((row) => row.section_slug));
}

async function storeSection(bookId, section) {
  const response = await fetch(`${REST}/ccel_book_sections?on_conflict=book_id,section_slug`, {
    method: "POST",
    headers: { ...headers, prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      book_id: bookId,
      section_slug: section.slug,
      section_index: section.order || 0,
      title: section.title || section.slug,
      html_content: section.html,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!response.ok) throw new Error(`store failed (HTTP ${response.status}): ${await response.text()}`);
}

async function syncBook(book) {
  const base = `https://www.ccel.org/ccel/${book.author_slug}/${book.work_slug}`;
  const sections = Array.isArray(book.sections) ? book.sections : [];
  if (!sections.length) {
    console.warn(`- ${book.author_slug}/${book.work_slug}: no stored contents, skipped`);
    return { stored: 0, failed: 0 };
  }

  const already = force ? new Set() : await storedSlugs(book.id);
  const todo = sections.filter((section) => section?.slug && !already.has(section.slug));
  console.log(`- ${book.author_slug}/${book.work_slug}: ${todo.length}/${sections.length} to fetch`);

  let stored = 0;
  let failed = 0;
  for (const section of todo) {
    const html = await readSection(base, section.slug);
    if (!html) {
      failed += 1;
      console.warn(`  ✗ ${section.slug}`);
    } else {
      try {
        await storeSection(book.id, { ...section, html });
        stored += 1;
        console.log(`  ✓ ${section.slug}`);
      } catch (error) {
        failed += 1;
        console.warn(`  ✗ ${section.slug}: ${error.message}`);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
  }
  return { stored, failed };
}

const catalogue = (await loadBooks()).slice(0, limit);
if (!catalogue.length) {
  console.log("No curated CCEL books matched.");
  process.exit(0);
}

let totalStored = 0;
let totalFailed = 0;
for (const book of catalogue) {
  const result = await syncBook(book);
  totalStored += result.stored;
  totalFailed += result.failed;
}

console.log(`\nDone: ${totalStored} section(s) stored, ${totalFailed} could not be read.`);
