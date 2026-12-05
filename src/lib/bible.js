// The full Bible from the Free Use Bible API (https://bible.helloao.org): static JSON on a
// global CDN with open CORS, so the browser reads it directly — no key, no proxy, no limits.
// The church reads the King James Version, which is public domain.
const BASE = "https://bible.helloao.org/api";

export const TRANSLATION = "eng_kjv";
export const TRANSLATION_NAME = "King James Version";
export const DEFAULT_PASSAGE = { book: "PSA", chapter: 119 };

// The 66 books with their chapter counts, fetched once per visit.
let booksPromise = null;
export function fetchBooks() {
  if (!booksPromise) {
    booksPromise = fetch(`${BASE}/${TRANSLATION}/books.json`)
      .then((res) => {
        if (!res.ok) throw new Error("Could not load the book list.");
        return res.json();
      })
      .then((data) =>
        (data.books || []).map((book) => ({
          id: book.id,
          name: book.commonName || book.name,
          chapters: book.numberOfChapters,
        })),
      )
      .catch((error) => {
        booksPromise = null;
        throw error;
      });
  }
  return booksPromise;
}

// One chapter's verses, kept in memory so going back and forth is instant.
const chapterCache = new Map();
export function fetchChapter(book, chapter) {
  const key = `${book}/${chapter}`;
  if (!chapterCache.has(key)) {
    chapterCache.set(
      key,
      fetch(`${BASE}/${TRANSLATION}/${book}/${chapter}.simple.json`)
        .then((res) => {
          if (!res.ok) throw new Error("Could not load that chapter.");
          return res.json();
        })
        .then((data) =>
          (data.chapter?.content || [])
            .filter((part) => part.type === "verse")
            .map((part) => ({ n: part.number, text: part.text })),
        )
        .catch((error) => {
          chapterCache.delete(key);
          throw error;
        }),
    );
  }
  return chapterCache.get(key);
}

export function bookName(books, id) {
  return books.find((book) => book.id === id)?.name || id;
}
