/**
 * The Christian classics catalogue.
 *
 * The catalogue is built and cached by the app's own server route
 * (src/routes/api/gutendex.js), which keeps a copy of the whole Gutendex catalogue
 * for hours so browsing never waits on that service. The browser caches the
 * catalogue too, then filters, searches and paginates it locally — so a category
 * or a next page can never come back blank or fail.
 *
 * The text of a book is fetched through the same-origin proxy and cached in
 * IndexedDB (see ./bookCache) so reopening it is instant.
 */

import { jsPDF } from "jspdf";
import { getCachedText, readLocal, setCachedText, writeLocal } from "./bookCache";

const CATALOG_TTL = 6 * 60 * 60 * 1000;
const BOOK_TTL = 24 * 60 * 60 * 1000;

// One-tap category chips. Each matches the book's subjects (and title).
export const CLASSIC_FILTERS = [
  { id: "all", label: "All Classics", keywords: [] },
  { id: "theology", label: "Theology", keywords: ["theolog", "doctrine", "dogmat", "apologet"] },
  {
    id: "devotional",
    label: "Devotional",
    keywords: ["devotion", "prayer", "meditation", "christian life", "sermon", "hymn"],
  },
  {
    id: "history",
    label: "Church History",
    keywords: ["church history", "history", "reformation", "fathers", "catholic church"],
  },
  {
    id: "biography",
    label: "Biography",
    keywords: ["biography", "autobiograph", "memoir", "correspondence", "life and"],
  },
];

/** Gutendex names come as "Last, First, dates" — show "First Last". */
export function formatAuthor(raw) {
  const name = String(raw || "").trim();
  if (!name) return "Unknown Author";
  const parts = name.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return name;
  return `${parts[1]} ${parts[0]}`;
}

function pickReadUrl(formats = {}) {
  return (
    formats["text/plain; charset=utf-8"] ||
    formats["text/plain"] ||
    formats["text/html"] ||
    null
  );
}

/** Gutenberg stores every ebook's plain text at a predictable path. */
export function gutenbergTextUrl(id) {
  return `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`;
}

export function normalizeBook(book) {
  return {
    external_id: String(book.id),
    title: book.title || "Untitled",
    author: formatAuthor(book.authors?.[0]?.name),
    cover_url: book.formats?.["image/jpeg"] || null,
    read_url: pickReadUrl(book.formats) || gutenbergTextUrl(book.id),
    subjects: book.subjects || [],
  };
}

/**
 * Keep the book the member just tapped, so the reader opens instantly instead of
 * waiting on the catalogue's single-book endpoint.
 */
export function rememberBook(book) {
  if (!book?.external_id) return;
  writeLocal(`rubc-gutendex-book:${book.external_id}`, book);
}

const CATALOG_KEY = "rubc-classics-catalogue";

/** The whole catalogue, from the server's cached copy (browser-cached for hours). */
export async function fetchCatalogue({ force = false } = {}) {
  if (!force) {
    const cached = readLocal(CATALOG_KEY, CATALOG_TTL);
    if (cached?.books?.length) return cached;
  }

  const response = await fetch("/api/gutendex?catalog=1", {
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(
      response.status === 502
        ? "The classics catalogue is busy right now. Please try again in a moment."
        : `The classics catalogue responded ${response.status}.`,
    );
  }

  const data = await response.json();
  const seen = new Set();
  const books = [];
  for (const book of data.books || []) {
    const normalized = normalizeBook(book);
    if (seen.has(normalized.external_id)) continue;
    seen.add(normalized.external_id);
    books.push(normalized);
  }
  if (!books.length) throw new Error("The classics catalogue came back empty.");

  const result = { books, source: data.source || "gutendex", saved: Date.now() };
  writeLocal(CATALOG_KEY, result);
  return result;
}

function haystack(book) {
  return [book.title, book.author, ...(book.subjects || [])].join(" ").toLowerCase();
}

/** Filter the catalogue by category chip and free-text search — all local. */
export function filterClassics(books, { filter = "all", query = "" } = {}) {
  const category = CLASSIC_FILTERS.find((option) => option.id === filter);
  const keywords = category?.keywords || [];
  const words = String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);

  return books.filter((book) => {
    const text = haystack(book);
    if (keywords.length && !keywords.some((keyword) => text.includes(keyword))) return false;
    return words.every((word) => text.includes(word));
  });
}

/** Kept for callers that only need the first match for a search phrase. */
export async function fetchCatalog({ search = "" } = {}) {
  const { books } = await fetchCatalogue();
  return { books: filterClassics(books, { query: search }) };
}

/**
 * One book's details. The catalogue's single-book endpoint is slow and sometimes
 * unavailable, so a book the member already has (their saved reading progress, or
 * the card they tapped) is used as a fallback and the plain text is still opened
 * from its predictable Gutenberg path.
 */
export async function fetchClassicBook(id, fallback = null) {
  const key = `rubc-gutendex-book:${id}`;
  const cached = readLocal(key, BOOK_TTL);
  if (cached) return cached;

  try {
    const response = await fetch(`/api/gutendex?id=${encodeURIComponent(id)}`, {
      headers: { accept: "application/json" },
    });
    if (!response.ok) throw new Error(`That book responded ${response.status}.`);
    const book = normalizeBook(await response.json());
    writeLocal(key, book);
    return book;
  } catch (error) {
    if (!fallback) throw error;
    const book = {
      external_id: String(id),
      title: fallback.title || "Untitled",
      author: fallback.author || "Unknown Author",
      cover_url: fallback.cover_url || null,
      read_url: fallback.read_url || gutenbergTextUrl(id),
      subjects: [],
    };
    writeLocal(key, book);
    return book;
  }
}

function safeFileName(title) {
  return String(title || "book")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
}

/** Save a book's text to the member's device as a PDF. */
export function downloadPdf(title, author, text) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 56;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const usable = pageWidth - margin * 2;
  const lineHeight = 15;
  let y = margin;

  doc.setFont("times", "bold");
  doc.setFontSize(20);
  const heading = doc.splitTextToSize(String(title || "Untitled"), usable);
  doc.text(heading, margin, y);
  y += heading.length * 24 + 4;

  if (author) {
    doc.setFont("times", "italic");
    doc.setFontSize(12);
    doc.text(String(author), margin, y);
    y += 24;
  }

  doc.setFont("times", "normal");
  doc.setFontSize(11.5);

  const paragraphs = String(text || "").split(/\n{2,}/);
  for (const paragraph of paragraphs) {
    const block = paragraph.trim();
    if (!block) continue;

    const lines = doc.splitTextToSize(block, usable);
    for (const line of lines) {
      if (y > pageHeight - margin) {
        doc.addPage();
        y = margin;
      }
      doc.text(line, margin, y);
      y += lineHeight;
    }
    y += 6; // a little air between paragraphs
  }

  doc.save(`${safeFileName(title)}.pdf`);
}

function htmlToText(html) {
  if (typeof DOMParser === "undefined") {
    return html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ");
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, head").forEach((node) => node.remove());
  doc
    .querySelectorAll("p, div, br, h1, h2, h3, h4, h5, h6, li, tr, blockquote, pre")
    .forEach((node) => node.append("\n\n"));
  return doc.body ? doc.body.textContent : "";
}

const START_MARK = /\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i;
const END_MARK = /\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i;

/** Remove Project Gutenberg's licence header and footer. */
export function stripGutenberg(raw) {
  let text = String(raw || "").replace(/\r\n?/g, "\n");
  const start = text.search(START_MARK);
  if (start >= 0) {
    const match = text.slice(start).match(START_MARK);
    text = text.slice(start + (match ? match[0].length : 0));
  }
  const end = text.search(END_MARK);
  if (end >= 0) text = text.slice(0, end);
  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitLongBlock(block, max) {
  const sentences = block.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [block];
  const chunks = [];
  let buffer = "";
  for (const sentence of sentences) {
    if (buffer && buffer.length + sentence.length > max) {
      chunks.push(buffer.trim());
      buffer = "";
    }
    if (sentence.length > max) {
      let rest = sentence;
      while (rest.length > max) {
        const cut = rest.lastIndexOf(" ", max);
        const at = cut > max * 0.5 ? cut : max;
        chunks.push(rest.slice(0, at).trim());
        rest = rest.slice(at);
      }
      buffer = rest;
      continue;
    }
    buffer += sentence;
  }
  if (buffer.trim()) chunks.push(buffer.trim());
  return chunks;
}

/** Split clean text into pages of roughly 1,800–2,200 characters on paragraph breaks. */
export function paginateText(text, min = 1800, max = 2200) {
  const blocks = String(text || "")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (!blocks.length) return [];

  const pages = [];
  let buffer = "";
  const flush = () => {
    if (buffer.trim()) pages.push(buffer.trim());
    buffer = "";
  };

  for (const block of blocks) {
    if (block.length > max) {
      flush();
      for (const chunk of splitLongBlock(block, max)) pages.push(chunk);
      continue;
    }
    if (buffer && buffer.length + block.length + 2 > max) flush();
    buffer = buffer ? `${buffer}\n\n${block}` : block;
    if (buffer.length >= min) flush();
  }
  flush();
  return pages;
}

/**
 * The plain text of a book. Gutenberg's file hosts do not send CORS headers, so
 * the app's own server route proxies the request (see src/routes/api/book-text.js).
 */
export async function fetchBookText(readUrl) {
  if (!readUrl) throw new Error("This edition has no readable text.");
  const cached = await getCachedText(readUrl);
  if (cached) return cached;

  const response = await fetch(`/api/book-text?url=${encodeURIComponent(readUrl)}`);
  if (!response.ok) throw new Error(`The book text responded ${response.status}.`);
  const raw = await response.text();
  const looksHtml = /\.html?($|\?)/i.test(readUrl) || /<html[\s>]/i.test(raw.slice(0, 400));
  const text = stripGutenberg(looksHtml ? htmlToText(raw) : raw);
  if (!text) throw new Error("That edition came back empty.");
  await setCachedText(readUrl, text);
  return text;
}
