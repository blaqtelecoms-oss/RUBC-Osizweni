/**
 * Pre-populate `ccel_book_sections` with the text of curated CCEL works.
 *
 * CCEL blocks the Edge Function with HTTP 403 (its "Establishing a secure
 * connection" challenge), so the reader serves chapters from Supabase instead.
 * This script prefers one static ThML/XML or plain-text source per work, maps
 * its sections to the catalogue and stores sanitized content. Individual HTML
 * pages are retained as a fallback for sections absent from the static source.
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
 *   --all-featured                    every featured and popular curated work (default)
 *   --limit=<n>                       stop after n works
 *   --section-offset=<n>               start at this index in each work's contents
 *   --batch-size=<n>                   fetch at most n sections per work
 *   --delay-ms=<n>                     delay between section requests (default: 1200)
 *   --force                           re-fetch sections already stored
 *
 * Repeat a batch with the next --section-offset to continue; stored sections
 * are always skipped, so re-running the same batch safely retries failures.
 */

/* global process, console, fetch, AbortSignal, setTimeout, URL */

import { parsePlainTextSections, parseThmlSections } from "./ccelStaticSections.mjs";
import { sanitizeCcelHtml } from "../../src/lib/ccelHtml.js";

const DEFAULT_CCEL_BASE_URL = "https://www.ccel.org";
const configuredCcelBase = new URL(process.env.CCEL_BASE_URL || DEFAULT_CCEL_BASE_URL);
if (
  configuredCcelBase.protocol !== "https:" ||
  configuredCcelBase.username ||
  configuredCcelBase.password ||
  configuredCcelBase.pathname !== "/" ||
  configuredCcelBase.search ||
  configuredCcelBase.hash
) {
  console.error("CCEL_BASE_URL must be an HTTPS origin for CCEL or an authorized mirror.");
  process.exit(1);
}
const CCEL_BASE_URL = configuredCcelBase.origin;
const REQUEST_HEADERS = {
  "user-agent": "RiseUpBibleChurchLibrary/1.0 (+https://rubcosizweni.com)",
  accept: "text/html,application/xhtml+xml,application/xml,text/plain;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
};
const THIN_TEXT = 400;
const MAX_SOURCE_BYTES = 24 * 1024 * 1024;
const DEFAULT_DELAY_MS = 1200;
const MAX_FETCH_ATTEMPTS = 4;
const ERROR_PAGE =
  /Error\s*-\s*Christian Classics Ethereal Library|Something went wrong|VIEWNAME is \d+|page (?:could not be found|not found)|Establishing a secure connection/i;

const POPULAR_BOOKS = [
  "kempis/imitation",
  "augustine/confessions",
  "bunyan/pilgrim",
  "lawrence/practice",
  "spurgeon/morneve",
  "spurgeon/grace",
  "murray/prayer",
  "murray/surrender",
  "calvin/institutes",
  "calvin/calcom01",
  "calvin/calcom34",
  "calvin/calcom38",
  "henry/mhc1",
];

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
const offsetArg = args.find((arg) => arg.startsWith("--section-offset="));
const sectionOffset = offsetArg ? Number(offsetArg.slice(17)) : 0;
const batchArg = args.find((arg) => arg.startsWith("--batch-size="));
const batchSize = batchArg ? Number(batchArg.slice(13)) : Infinity;
const delayArg = args.find((arg) => arg.startsWith("--delay-ms="));
const delayMs = delayArg ? Number(delayArg.slice(11)) : DEFAULT_DELAY_MS;

if (
  (limitArg && (!Number.isInteger(limit) || limit < 1)) ||
  !Number.isInteger(sectionOffset) ||
  sectionOffset < 0 ||
  (batchArg && (!Number.isInteger(batchSize) || batchSize < 1)) ||
  !Number.isInteger(delayMs) ||
  delayMs < 0
) {
  console.error("Use positive integers for --limit and --batch-size, a non-negative integer for --section-offset and --delay-ms.");
  process.exit(1);
}

function textLength(html) {
  return String(html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().length;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryDelay(response, attempt) {
  const retryAfter = response?.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const dateDelay = Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(dateDelay) && dateDelay > 0) return dateDelay;
  }
  return Math.min(30000, 2000 * 2 ** attempt);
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
  for (let attempt = 0; attempt < MAX_FETCH_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: REQUEST_HEADERS,
        redirect: "follow",
        signal: AbortSignal.timeout(30000),
      });
      if ((response.status === 429 || response.status >= 500) && attempt < MAX_FETCH_ATTEMPTS - 1) {
        const delay = retryDelay(response, attempt);
        await response.body?.cancel();
        await sleep(delay);
        continue;
      }
      if (!response.ok) return { status: response.status, text: "" };
      return { status: response.status, text: await response.text() };
    } catch (error) {
      if (attempt === MAX_FETCH_ATTEMPTS - 1) {
        return { status: 0, text: "", error: error?.message || String(error) };
      }
      await sleep(Math.min(30000, 2000 * 2 ** attempt));
    }
  }
  return { status: 0, text: "" };
}

/** One section's clean HTML, or "" when CCEL has nothing readable. */
async function readSection(base, slug, staticSections) {
  if (staticSections.has(slug)) return { html: staticSections.get(slug), blocked: false };

  const fragment = await fetchPage(`${base}/${slug}.html?html=true`);
  if (fragment.text && !ERROR_PAGE.test(fragment.text)) {
    const html = sanitizeCcelHtml(fragment.text);
    if (textLength(html) >= THIN_TEXT) return { html, blocked: false };
  }
  await sleep(delayMs);

  const page = await fetchPage(`${base}/${slug}.html`);
  if (page.text && !ERROR_PAGE.test(page.text)) {
    const html = sanitizeCcelHtml(extractContent(page.text));
    if (textLength(html) >= THIN_TEXT) return { html, blocked: false };
  }
  const statuses = [fragment, page].map((result) =>
    result.status ? `HTTP ${result.status}` : result.error || "request failed",
  );
  return {
    html: "",
    blocked: fragment.status === 403 || page.status === 403,
    reason: `no readable text (${statuses.join(", ")})`,
  };
}

/** Fetch and parse one complete static source before falling back to HTML pages. */
async function readStaticSections(book) {
  const { author_slug: author, work_slug: work } = book;
  const stem = `${CCEL_BASE_URL}/ccel/${author}/${work}`;
  const candidates = [
    { url: `${stem}/files/${work}.xml`, format: "xml" },
    { url: `${stem}.xml`, format: "xml" },
    { url: `${stem}/files/${work}.txt`, format: "text" },
    { url: `${stem}.txt`, format: "text" },
  ];
  let blockedSource = "";

  for (const candidate of candidates) {
    const response = await fetchPage(candidate.url);
    if (response.status === 403) {
      blockedSource ||= candidate.url;
      await sleep(delayMs);
      continue;
    }
    if (!response.text || response.text.length > MAX_SOURCE_BYTES || ERROR_PAGE.test(response.text)) {
      if (response.status !== 404 && response.status !== 410) await sleep(delayMs);
      continue;
    }
    const sections =
      candidate.format === "xml"
        ? parseThmlSections(response.text, work, book.sections)
        : parsePlainTextSections(response.text, book.sections);
    if (sections.size) return { sections, blocked: false, source: candidate.url };
    await sleep(delayMs);
  }

  return { sections: new Map(), blocked: !!blockedSource, source: blockedSource };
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
  const popularFilters = POPULAR_BOOKS.map((pair) => {
    const [author, work] = pair.split("/");
    return `and(author_slug.eq.${author},work_slug.eq.${work})`;
  });
  const query =
    `${REST}/ccel_library_books?select=id,author_slug,work_slug,sections&source=eq.ccel&is_available=eq.true` +
    `&or=(${["is_featured.eq.true", ...popularFilters].join(",")})&order=title`;
  const response = await fetch(query, { headers });
  if (!response.ok) throw new Error(`Could not read the catalogue (HTTP ${response.status}).`);
  return response.json();
}

async function storedSlugs(bookId) {
  const response = await fetch(`${REST}/ccel_book_sections?select=section_slug&book_id=eq.${bookId}`, { headers });
  if (!response.ok) throw new Error(`Could not read stored sections (HTTP ${response.status}).`);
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
  const base = `${CCEL_BASE_URL}/ccel/${book.author_slug}/${book.work_slug}`;
  const sections = Array.isArray(book.sections) ? book.sections : [];
  if (!sections.length) {
    console.warn(`- ${book.author_slug}/${book.work_slug}: no stored contents, skipped`);
    return { stored: 0, failed: 0 };
  }

  const batch = sections.slice(sectionOffset, sectionOffset + batchSize);
  const already = force ? new Set() : await storedSlugs(book.id);
  const todo = batch.filter((section) => section?.slug && !already.has(section.slug));
  console.log(
    `- ${book.author_slug}/${book.work_slug}: ${todo.length}/${batch.length} to fetch ` +
      `(sections ${sectionOffset + 1}-${sectionOffset + batch.length} of ${sections.length})`,
  );

  if (!todo.length) return { stored: 0, failed: 0 };
  const staticResult = await readStaticSections(book);
  if (staticResult.blocked) {
    console.warn(`  Static source returned HTTP 403: ${staticResult.source}`);
    console.warn("  Trying the individual-section fallback once before stopping on a repeated 403.");
  } else if (staticResult.source) {
    console.log(`  Static source: ${staticResult.source} (${staticResult.sections.size} section(s) matched)`);
  } else {
    console.log("  No usable static source; falling back to individual section pages.");
  }

  let stored = 0;
  let failed = 0;
  let blocked = false;
  for (const section of todo) {
    const result = await readSection(base, section.slug, staticResult.sections);
    const { html } = result;
    if (!html) {
      failed += 1;
      console.warn(`  ✗ ${section.slug}: ${result.reason}`);
      if (result.blocked) {
        blocked = true;
        console.warn("  CCEL returned HTTP 403; stopping this sync to avoid repeated blocked requests.");
        break;
      }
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
    await sleep(delayMs);
  }
  return { stored, failed, blocked };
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
  if (result.blocked) {
    process.exitCode = 1;
    break;
  }
}

console.log(`\nDone: ${totalStored} section(s) stored, ${totalFailed} could not be read.`);
