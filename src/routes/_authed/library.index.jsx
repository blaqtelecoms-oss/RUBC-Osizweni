import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { BookOpen, Search } from "lucide-react";
import { toast } from "sonner";
import PageTitle from "@/components/shell/PageTitle";
import EmptyState from "@/components/shell/EmptyState";
import BookCard from "@/components/library/BookCard";
import { ContinueReadingBanner, SavedBooks } from "@/components/library/ContinueReading";
import { supabase } from "@/lib/supabase";
import { listReadingProgress, toggleBookmark } from "@/lib/readingProgress";
import { LIBRARY_FILTERS, matchesFilter, searchBooks } from "@/lib/ccel";

export const Route = createFileRoute("/_authed/library/")({
  head: () => ({ meta: [{ title: "Library — Rise-Up Bible Church" }] }),
  component: LibraryPage,
});

function LibraryPage() {
  const [books, setBooks] = useState([]);
  const [state, setState] = useState("loading");
  const [error, setError] = useState(null);
  const [progressRows, setProgressRows] = useState([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  const progressMap = useMemo(() => {
    const map = {};
    for (const row of progressRows) map[row.book_id] = row;
    return map;
  }, [progressRows]);

  const bookmarkedIds = useMemo(
    () => new Set(progressRows.filter((row) => row.is_bookmarked).map((row) => row.book_id)),
    [progressRows],
  );

  const refreshProgress = useCallback(async () => {
    try {
      setProgressRows(await listReadingProgress(supabase));
    } catch {
      // Browsing the catalogue still works without progress.
    }
  }, []);

  const loadBooks = useCallback(async () => {
    setState("loading");
    setError(null);
    const { data, error: loadError } = await supabase
      .from("ccel_library_books")
      .select("*")
      .order("is_featured", { ascending: false })
      .order("title", { ascending: true });
    if (loadError) {
      setError(loadError.message);
      setState("error");
      return;
    }
    setBooks(data || []);
    setState("ready");
  }, []);

  useEffect(() => {
    loadBooks();
    refreshProgress();
  }, [loadBooks, refreshProgress]);

  const filtered = useMemo(() => {
    const matching = searchBooks(books, query);
    return matching.filter((book) => matchesFilter(book, filter, bookmarkedIds));
  }, [books, query, filter, bookmarkedIds]);

  const savedRows = progressRows.filter((row) => row.is_bookmarked && row.book);

  const save = async (book, current) => {
    setProgressRows((rows) => {
      const existing = rows.find((row) => row.book_id === book.id);
      if (existing) {
        return rows.map((row) =>
          row === existing ? { ...row, is_bookmarked: !current } : row,
        );
      }
      return [
        {
          id: `optimistic-${book.id}`,
          book_id: book.id,
          book,
          current_section_index: 0,
          progress_percent: 0,
          is_bookmarked: true,
        },
        ...rows,
      ];
    });
    try {
      await toggleBookmark(supabase, book.id, current);
      toast(current ? "Removed from saved books" : "Saved to your reading list");
    } catch {
      toast("Couldn’t update your saved books.");
    }
    refreshProgress();
  };

  return (
    <div>
      <PageTitle
        eyebrow="Members portal"
        title="Library"
        subtitle="Christian classics, commentaries and church resources"
      />

      <ContinueReadingBanner />
      <SavedBooks rows={savedRows} />

      <div className="mb-3 flex items-center gap-2.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
        <Search className="h-4 w-4 text-mu" aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by title, author or description"
          aria-label="Search the library"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-mu"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="text-[10px] font-semibold uppercase tracking-[0.12em] text-mu hover:text-[var(--brand)]"
          >
            Clear
          </button>
        ) : null}
      </div>

      <div className="no-scrollbar -mx-[18px] mb-4 flex gap-2 overflow-x-auto px-[18px] md:mx-0 md:px-0">
        {LIBRARY_FILTERS.map((option) => (
          <button
            key={option.id}
            type="button"
            data-on={filter === option.id}
            onClick={() => setFilter(option.id)}
            className="chip"
            aria-pressed={filter === option.id}
          >
            {option.label}
          </button>
        ))}
      </div>

      {state === "loading" ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className="h-[236px] animate-pulse rounded-[22px] bg-[rgba(25,21,16,0.05)]" />
          ))}
        </div>
      ) : state === "error" ? (
        <EmptyState
          icon={BookOpen}
          title="The library didn’t load"
          hint={error}
          action={
            <button type="button" className="pill-btn mt-2" onClick={loadBooks}>
              Try again
            </button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={books.length ? "Nothing matches that search" : "Nothing published yet"}
          hint={
            books.length
              ? filter === "bookmarked"
                ? "Save a book with the bookmark button and it will appear here."
                : "Try another word or choose a different category."
              : "The church office publishes study guides and books here."
          }
        />
      ) : (
        <>
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-mu">
            {filtered.length} {filtered.length === 1 ? "book" : "books"}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {filtered.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                progress={progressMap[book.id]}
                saved={bookmarkedIds.has(book.id)}
                onToggleSave={save}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
