import { createFileRoute } from "@tanstack/react-router";

// Server route: the church library's Christian classics catalogue.
//
// Gutendex (https://gutendex.com) carries the richest metadata, but it is a small
// free service that regularly answers 502/503 and rate-limits bursts of requests.
// So the whole catalogue is built once, kept in memory for 12 hours, and every
// page/search/filter is served from that copy — the library never waits on
// Gutendex per click. When Gutendex cannot be reached, Project Gutenberg's own
// OPDS search is used instead, so the library still opens.
const GUTENDEX = "https://gutendex.com/books/";
const OPDS = "https://www.gutenberg.org/ebooks/search.opds/";
const USER_AGENT = "RiseUpBibleChurchLibrary/1.0 (+https://rubcosizweni.com)";

const CATALOG_PAGES = 5;
const CATALOG_TTL = 12 * 60 * 60 * 1000;
const BOOK_TTL = 24 * 60 * 60 * 1000;
const TIMEOUT = 6000;
const BUILD_BUDGET = 10000;

// Project Gutenberg search terms, and the subject each result is tagged with so
// the library's category chips still work when Gutendex is down.
const FALLBACK_QUERIES = [
  ["christianity", ""],
  ["theology", "Theology"],
  ["devotional", "Devotional"],
  ["church history", "Church history"],
  ["biography", "Biography"],
];

let catalog = { at: 0, books: [], source: "" };
let building = null;
const bookCache = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function json(body, maxAge = 3600) {
  return new Response(JSON.stringify(body), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${maxAge}`,
    },
  });
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { accept: "application/json", "user-agent": USER_AGENT },
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!response.ok) throw new Error(`responded ${response.status}`);
  return response.json();
}

const FORMAT_KEYS = ["image/jpeg", "text/plain; charset=utf-8", "text/plain", "text/html"];

/** Only the fields the library shows — keeps the catalogue small enough to cache. */
function slim(book) {
  const formats = {};
  for (const key of FORMAT_KEYS) {
    if (book.formats?.[key]) formats[key] = book.formats[key];
  }
  return {
    id: book.id,
    title: book.title || "Untitled",
    authors: (book.authors || []).slice(0, 1).map((author) => ({ name: author.name })),
    formats,
    subjects: (book.subjects || []).slice(0, 8),
  };
}

async function fromGutendex() {
  const books = [];
  const seen = new Set();
  const deadline = Date.now() + BUILD_BUDGET;
  let misses = 0;

  for (let page = 1; page <= CATALOG_PAGES; page += 1) {
    if (Date.now() > deadline) break;

    let data = null;
    for (let attempt = 0; attempt < 2 && !data; attempt += 1) {
      try {
        data = await fetchJson(`${GUTENDEX}?topic=christianity&page=${page}`);
      } catch {
        if (attempt === 0) await sleep(300);
      }
    }

    if (!data) {
      misses += 1;
      if (misses >= 2) break;
      continue;
    }
    misses = 0;

    for (const book of data.results || []) {
      if (!book?.id || seen.has(book.id)) continue;
      seen.add(book.id);
      books.push(slim(book));
    }
    if (!data.next) break;
  }

  return books;
}

function decodeXml(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'");
}

function parseOpds(xml, category) {
  const books = [];
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];

  for (const entry of entries) {
    const id = entry.match(/<id>https:\/\/www\.gutenberg\.org\/ebooks\/(\d+)\.opds<\/id>/);
    if (!id) continue;

    const title = decodeXml((entry.match(/<title>([\s\S]*?)<\/title>/) || [])[1]).trim();
    const content = decodeXml((entry.match(/<content[^>]*>([\s\S]*?)<\/content>/) || [])[1]).trim();
    // `content` is the author for a name match, but a download count otherwise.
    const looksLikeAuthor = content && content.length < 60 && !/[:()]|\d+\s+downloads?$/i.test(content);

    books.push({
      id: Number(id[1]),
      title: title || "Untitled",
      authors: looksLikeAuthor ? [{ name: content }] : [],
      formats: {
        "image/jpeg": `https://www.gutenberg.org/cache/epub/${id[1]}/pg${id[1]}.cover.medium.jpg`,
      },
      subjects: category ? [category] : [],
    });
  }

  return books;
}

async function fromGutenberg() {
  const results = await Promise.allSettled(
    FALLBACK_QUERIES.map(async ([query, category]) => {
      const response = await fetch(`${OPDS}?query=${encodeURIComponent(query)}&submit_search=Go%21`, {
        headers: { accept: "application/atom+xml", "user-agent": USER_AGENT },
        redirect: "follow",
        signal: AbortSignal.timeout(TIMEOUT),
      });
      if (!response.ok) throw new Error(`responded ${response.status}`);
      return parseOpds(await response.text(), category);
    }),
  );

  const merged = new Map();
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const book of result.value) {
      const existing = merged.get(book.id);
      if (existing) {
        existing.subjects = [...new Set([...existing.subjects, ...book.subjects])];
        if (!existing.authors.length) existing.authors = book.authors;
      } else {
        merged.set(book.id, book);
      }
    }
  }
  return [...merged.values()];
}

async function buildCatalog() {
  let books = [];
  let source = "gutendex";

  try {
    books = await fromGutendex();
  } catch {
    books = [];
  }

  if (books.length < 24) {
    const fallback = await fromGutenberg().catch(() => []);
    if (fallback.length) {
      books = fallback;
      source = "gutenberg";
    }
  }

  return { at: Date.now(), books, source };
}

function getCatalog() {
  if (catalog.books.length && Date.now() - catalog.at < CATALOG_TTL) return Promise.resolve(catalog);
  if (!building) {
    building = buildCatalog()
      .then((next) => {
        if (next.books.length) catalog = next;
        return catalog;
      })
      .finally(() => {
        building = null;
      });
  }
  return building;
}

export const Route = createFileRoute("/api/gutendex")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const id = new URL(request.url).searchParams.get("id");

        // One book's details, for a reader opened without the card that led to it.
        if (id) {
          if (!/^\d+$/.test(id)) return new Response("That book id is not valid.", { status: 400 });

          const cached = bookCache.get(id);
          if (cached && Date.now() - cached.at < BOOK_TTL) return json(cached.book, 86400);

          try {
            const book = slim(await fetchJson(`${GUTENDEX}${id}/`));
            bookCache.set(id, { at: Date.now(), book });
            return json(book, 86400);
          } catch {
            return new Response("The classics catalogue could not be reached.", { status: 502 });
          }
        }

        const current = await getCatalog();
        if (!current.books.length) {
          return new Response("The classics catalogue could not be reached.", { status: 502 });
        }

        return json({
          books: current.books,
          source: current.source,
          fetched_at: current.at,
        });
      },
    },
  },
});
