/**
 * The CCEL (Christian Classics Ethereal Library) library.
 *
 * CCEL has no public JSON catalogue, so the church's curated catalogue lives in
 * Supabase (`ccel_library_books`) and each work's sections are fetched one at a
 * time from CCEL's clean HTML endpoint through the fetch-ccel-section Edge
 * Function, which removes the CORS barrier and sanitizes the HTML.
 */

import { jsPDF } from "jspdf";
import { readLocal, writeLocal } from "./bookCache";
import { ccelHtmlToText, sanitizeCcelHtml } from "./ccelHtml";

const SECTION_TTL = 30 * 24 * 60 * 60 * 1000;
const memoryCache = new Map();

export const LIBRARY_FILTERS = [
  { id: "all", label: "All" },
  { id: "devotional", label: "Devotional" },
  { id: "theology", label: "Theology" },
  { id: "commentaries", label: "Commentaries" },
  { id: "fathers", label: "Church Fathers" },
  { id: "church", label: "Church Resources" },
  { id: "bookmarked", label: "Bookmarked" },
];

/** Does a catalogue row belong to the selected filter pill? */
export function matchesFilter(book, filter, bookmarkedIds = new Set()) {
  switch (filter) {
    case "devotional":
      return book.category === "Devotional";
    case "theology":
      return book.category === "Theology";
    case "commentaries":
      return !!book.is_commentary || /^commentar/i.test(book.category || "");
    case "fathers":
      return book.category === "Church Fathers";
    case "church":
      return book.source === "church";
    case "bookmarked":
      return bookmarkedIds.has(book.id);
    default:
      return true;
  }
}

/** Instant search across a book's title, author and description. */
export function searchBooks(books, query) {
  const words = String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return books;
  return books.filter((book) => {
    const text = `${book.title} ${book.author} ${book.description || ""} ${book.category}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function sectionAt(book, index) {
  const sections = book?.sections || [];
  if (!sections.length) return null;
  return sections[Math.min(Math.max(index, 0), sections.length - 1)];
}

export function sectionIndexFor(book, slugOrIndex) {
  const sections = book?.sections || [];
  if (!sections.length) return 0;
  if (typeof slugOrIndex === "number" && Number.isFinite(slugOrIndex)) {
    return Math.min(Math.max(slugOrIndex, 0), sections.length - 1);
  }
  const index = sections.findIndex((section) => section.slug === slugOrIndex);
  return index >= 0 ? index : 0;
}

export function sectionProgress(index, total) {
  if (!total) return 0;
  return Math.round(((index + 1) / total) * 100);
}

/** Where a catalogue row opens: a church file or the in-app CCEL reader. */
export function bookLink(book, progress = null) {
  if (book.source === "church") {
    return { to: "/library/$itemId", params: { itemId: book.id } };
  }
  const section =
    progress?.current_section_slug || sectionAt(book, progress?.current_section_index || 0)?.slug;
  return {
    to: "/library/read/$bookId",
    params: { bookId: book.id },
    search: section ? { section } : {},
  };
}

function sectionCacheKey(book, section) {
  return `rubc-ccel-section:${book.author_slug}/${book.work_slug}/${section.slug}`;
}

/**
 * One section's sanitized HTML. Cached in localStorage so page turns are
 * instant and the last-read sections still open offline.
 */
export async function fetchCcelSection(book, section) {
  if (!book?.author_slug || !book?.work_slug || !section?.slug) {
    throw new Error("This work has no readable sections.");
  }

  const key = sectionCacheKey(book, section);
  if (memoryCache.has(key)) return memoryCache.get(key);
  const cached = readLocal(key, SECTION_TTL);
  if (cached) {
    const html = sanitizeCcelHtml(cached);
    memoryCache.set(key, html);
    return html;
  }

  const query = new URLSearchParams({
    author: book.author_slug,
    work: book.work_slug,
    section: section.slug,
  });

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const anonKey =
    import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl) throw new Error("The CCEL reader is not configured.");
  const functionsBase = supabaseUrl.replace(/\/+$/, "");

  let response;
  try {
    response = await fetch(
      `${functionsBase}/functions/v1/fetch-ccel-section?${query.toString()}`,
      { headers: anonKey ? { apikey: anonKey, authorization: `Bearer ${anonKey}` } : undefined },
    );
  } catch {
    throw new Error("CCEL could not be reached. Check your connection and try again.");
  }
  if (!response.ok) {
    let message = `CCEL responded ${response.status}. Please try again in a moment.`;
    try {
      const body = await response.json();
      if (body?.error) message = body.error;
    } catch {
      // Keep the status message.
    }
    throw new Error(message);
  }

  const data = await response.json();
  if (!data?.html) throw new Error("That section came back empty.");
  const html = sanitizeCcelHtml(data.html);
  memoryCache.set(key, html);
  writeLocal(key, html);
  return html;
}

function safeFileName(title) {
  return String(title || "book")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
}

/** Save the open section to the member's device as a PDF. */
export function downloadSectionPdf(book, section, html) {
  const text = ccelHtmlToText(html);
  if (!text) return;

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 56;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const usable = pageWidth - margin * 2;
  const lineHeight = 15;
  let y = margin;

  doc.setFont("times", "bold");
  doc.setFontSize(19);
  const heading = doc.splitTextToSize(String(book.title || "Untitled"), usable);
  doc.text(heading, margin, y);
  y += heading.length * 23 + 4;

  doc.setFont("times", "italic");
  doc.setFontSize(12);
  doc.text(String(book.author || ""), margin, y);
  y += 20;

  doc.setFont("times", "normal");
  doc.setFontSize(12);
  if (section?.title) {
    doc.text(doc.splitTextToSize(section.title, usable), margin, y);
    y += 24;
  }

  doc.setFontSize(11.5);
  for (const paragraph of text.split(/\n{2,}/)) {
    const block = paragraph.trim();
    if (!block) continue;
    for (const line of doc.splitTextToSize(block, usable)) {
      if (y > pageHeight - margin) {
        doc.addPage();
        y = margin;
      }
      doc.text(line, margin, y);
      y += lineHeight;
    }
    y += 6;
  }

  doc.save(`${safeFileName(`${book.title} - ${section?.title || ""}`)}.pdf`);
}
