/**
 * The CCEL (Christian Classics Ethereal Library) library.
 *
 * The whole CCEL catalogue lives in Supabase (`ccel_library_books`, kept in step
 * by supabase/scripts/sync-ccel-catalogue.mjs) alongside the church's own uploads.
 * A work's table of contents is read on first open through the ccel-work Edge
 * Function, and each section's text through fetch-ccel-section — both exist
 * because CCEL sends no CORS headers, and both sanitize what they return.
 */

import { jsPDF } from "jspdf";
import { readLocal, writeLocal } from "./bookCache";
import { ccelHtmlToText, sanitizeCcelHtml } from "./ccelHtml";

const SECTION_TTL = 30 * 24 * 60 * 60 * 1000;
const memoryCache = new Map();

/**
 * The classics tab's filter pills. Categories are the era of the work, derived
 * from its author's dates when the catalogue is synced.
 */
export const LIBRARY_FILTERS = [
  { id: "all", label: "All" },
  { id: "church-fathers", label: "Church Fathers", category: "Church Fathers" },
  { id: "medieval", label: "Medieval", category: "Medieval" },
  { id: "reformation", label: "Reformation", category: "Reformation" },
  { id: "modern", label: "Modern", category: "Modern" },
  { id: "commentaries", label: "Commentaries" },
  { id: "bookmarked", label: "Bookmarked" },
];

/** The category a filter pill asks the catalogue for, if any. */
export function filterCategory(filter) {
  return LIBRARY_FILTERS.find((option) => option.id === filter)?.category || null;
}

/** Does a catalogue row belong to the selected filter pill? */
export function matchesFilter(book, filter, bookmarkedIds = new Set()) {
  if (filter === "all") return true;
  if (filter === "bookmarked") return bookmarkedIds.has(book.id);
  if (filter === "commentaries") {
    return !!book.is_commentary || /commentar/i.test(book.category || "");
  }
  const category = filterCategory(filter);
  return category ? book.category === category : true;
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
  // Progress parked on the first section is a title page, not a place to resume:
  // the reader opens on the work's text instead.
  const index = progress?.current_section_index || 0;
  const section =
    index > 0 ? progress?.current_section_slug || sectionAt(book, index)?.slug : null;
  return {
    to: "/library/read/$bookId",
    params: { bookId: book.id },
    search: section ? { section } : {},
  };
}

function sectionCacheKey(author, work, section) {
  return `rubc-ccel-section:v2:${author}/${work}/${section.slug}`;
}

/** The Supabase Edge Function that fronts CCEL for the browser. */
function functionsEndpoint(name, params) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const anonKey =
    import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl) throw new Error("The CCEL reader is not configured.");
  const query = new URLSearchParams(params);
  return {
    url: `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/${name}?${query.toString()}`,
    headers: anonKey ? { apikey: anonKey, authorization: `Bearer ${anonKey}` } : undefined,
  };
}

const workCache = new Map();

/**
 * A work's table of contents. The catalogue holds a few thousand works, so a
 * work's sections are read from CCEL the first time it is opened and cached.
 *
 * Resolves to `{ sections, edition, unavailable }`. The edition is the author and
 * work the sections actually live under: a work printed inside a larger volume
 * (the Ante-Nicene fathers) is read from the volume's own CCEL path.
 */
export async function fetchCcelWork(authorSlug, workSlug) {
  if (!authorSlug || !workSlug) throw new Error("This work has no readable sections.");

  const key = `rubc-ccel-work:v2:${authorSlug}/${workSlug}`;
  if (workCache.has(key)) return workCache.get(key);
  const cached = readLocal(key, SECTION_TTL);
  if (cached && Array.isArray(cached.sections) && cached.sections.length) {
    workCache.set(key, cached);
    return cached;
  }

  const { url, headers } = functionsEndpoint("ccel-work", {
    author: authorSlug,
    work: workSlug,
  });

  let response;
  try {
    response = await fetch(url, { headers });
  } catch {
    throw new Error("CCEL could not be reached. Check your connection and try again.");
  }
  if (!response.ok) {
    throw new Error(`CCEL responded ${response.status}. Please try again in a moment.`);
  }

  const data = await response.json();
  const sections = (data?.sections || [])
    .filter((section) => section?.slug)
    .map((section, index) => ({
      slug: section.slug,
      title: section.title || section.slug,
      order: section.order || index + 1,
    }));
  const edition = {
    author: data?.author || authorSlug,
    work: data?.work || workSlug,
  };

  if (!sections.length) {
    if (data?.unavailable) {
      const missing = { sections: [], edition, unavailable: true };
      workCache.set(key, missing);
      return missing;
    }
    throw new Error("CCEL has no contents for this work yet.");
  }

  const resolved = { sections, edition, unavailable: false };
  workCache.set(key, resolved);
  writeLocal(key, resolved);
  return resolved;
}

/** The sections nested under one section — a chapter's parts, a book's chapters. */
export function childSections(sections, section) {
  if (!section?.slug) return [];
  const prefix = `${section.slug}.`;
  return (sections || []).filter((candidate) => candidate.slug.startsWith(prefix));
}

/**
 * One section's sanitized HTML. Cached in localStorage so page turns are
 * instant and the last-read sections still open offline.
 */
export async function fetchCcelSection(book, section, edition = null) {
  const author = edition?.author || book?.author_slug;
  const work = edition?.work || book?.work_slug;
  if (!author || !work || !section?.slug) {
    throw new Error("This work has no readable sections.");
  }

  const key = sectionCacheKey(author, work, section);
  if (memoryCache.has(key)) return memoryCache.get(key);
  const cached = readLocal(key, SECTION_TTL);
  if (cached) {
    const html = sanitizeCcelHtml(cached);
    memoryCache.set(key, html);
    return html;
  }

  const { url, headers } = functionsEndpoint("fetch-ccel-section", {
    author,
    work,
    section: section.slug,
  });

  let response;
  try {
    response = await fetch(url, { headers });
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
