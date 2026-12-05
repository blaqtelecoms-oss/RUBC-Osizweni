import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Library,
  Search,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import PageTitle from "@/components/shell/PageTitle";
import EmptyState from "@/components/shell/EmptyState";
import BookCover from "@/components/library/BookCover";
import {
  ContinueReadingBanner,
  SavedBooks,
  readerLink,
} from "@/components/library/ContinueReading";
import { supabase } from "@/lib/supabase";
import { listReadingProgress, toggleBookmark } from "@/lib/readingProgress";
import { CLASSIC_FILTERS, fetchCatalogue, filterClassics, rememberBook } from "@/lib/gutendex";

const PAGE_SIZE = 24;

export const Route = createFileRoute("/_authed/library/")({
  head: () => ({ meta: [{ title: "Library — Rise-Up Bible Church" }] }),
  component: LibraryPage,
});

function useDebounced(value, delay = 400) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

const progressKey = (source, bookId) => `${source}:${bookId}`;

function BookmarkButton({ saved, onClick, title }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={saved}
      aria-label={saved ? `Remove ${title} from saved books` : `Save ${title}`}
      className={`flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur transition-colors ${
        saved
          ? "border-[#ff6600] bg-[#ff6600] text-white"
          : "border-[rgba(28,25,23,0.15)] bg-white/85 text-[#3a332b] hover:border-[#ff6600] hover:text-[#ff6600]"
      }`}
    >
      <Bookmark className={`h-3.5 w-3.5 ${saved ? "fill-current" : ""}`} aria-hidden="true" />
    </button>
  );
}

function LibraryPage() {
  const [tab, setTab] = useState("church");
  const [progressRows, setProgressRows] = useState([]);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query);

  // Church resources
  const [churchBooks, setChurchBooks] = useState([]);
  const [churchState, setChurchState] = useState("loading");
  const [churchError, setChurchError] = useState(null);

  // Christian classics
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [catalogue, setCatalogue] = useState([]);
  const [classicsState, setClassicsState] = useState("loading");
  const [classicsError, setClassicsError] = useState(null);

  const progressMap = useMemo(() => {
    const map = {};
    for (const row of progressRows) map[progressKey(row.source, row.book_id)] = row;
    return map;
  }, [progressRows]);

  const refreshProgress = useCallback(async () => {
    try {
      setProgressRows(await listReadingProgress(supabase));
    } catch {
      // Browsing the catalogue still works without progress.
    }
  }, []);

  useEffect(() => {
    refreshProgress();
  }, [refreshProgress]);

  const loadChurch = useCallback(async () => {
    setChurchState("loading");
    setChurchError(null);
    const { data, error } = await supabase
      .from("church_library_books")
      .select("*")
      .order("is_featured", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) {
      setChurchError(error.message);
      setChurchState("error");
      return;
    }
    setChurchBooks(data || []);
    setChurchState("ready");
  }, []);

  useEffect(() => {
    loadChurch();
  }, [loadChurch]);

  // The whole catalogue is fetched once and then searched, filtered and paged here,
  // so a category or a next page never waits on — or fails with — the catalogue API.
  const loadClassics = useCallback(async (force = false) => {
    setClassicsState("loading");
    setClassicsError(null);
    try {
      const result = await fetchCatalogue({ force });
      setCatalogue(result.books);
      setClassicsState("ready");
    } catch (error) {
      setClassicsError(error.message || "The classics catalogue could not be reached.");
      setClassicsState("error");
    }
  }, []);

  useEffect(() => {
    loadClassics();
  }, [loadClassics]);

  const classics = useMemo(
    () => filterClassics(catalogue, { filter, query: debouncedQuery }),
    [catalogue, filter, debouncedQuery],
  );

  // Any new search or category resets the list to its first page.
  useEffect(() => {
    setPage(1);
  }, [filter, debouncedQuery]);

  const pageCount = Math.max(1, Math.ceil(classics.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageBooks = classics.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const save = async (book) => {
    const key = progressKey(book.source, book.book_id);
    const current = !!progressMap[key]?.is_bookmarked;
    setProgressRows((rows) => {
      const existing = rows.find((r) => progressKey(r.source, r.book_id) === key);
      if (existing) {
        return rows.map((r) => (r === existing ? { ...r, is_bookmarked: !current } : r));
      }
      return [
        {
          id: key,
          source: book.source,
          book_id: String(book.book_id),
          title: book.title,
          author: book.author,
          cover_url: book.cover_url,
          read_url: book.read_url,
          progress_percent: 0,
          current_page: 1,
          total_pages: 1,
          is_bookmarked: true,
        },
        ...rows,
      ];
    });
    try {
      await toggleBookmark(supabase, book, current);
      toast(current ? "Removed from saved books" : "Saved to your reading list");
      refreshProgress();
    } catch {
      toast("Couldn’t update your saved books.");
      refreshProgress();
    }
  };

  const savedRows = progressRows.filter((row) => row.is_bookmarked);

  const churchFiltered = churchBooks.filter((book) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${book.title} ${book.author || ""} ${book.category || ""}`.toLowerCase().includes(q);
  });

  return (
    <div>
      <PageTitle
        eyebrow="Members portal"
        title="Library"
        subtitle="Christian classics, study guides and church resources"
      />

      <ContinueReadingBanner />
      <SavedBooks rows={savedRows} onOpen={readerLink} />

      <div className="mb-4 flex gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)] p-1">
        {[
          { id: "church", label: "Church resources", icon: Library },
          { id: "classics", label: "Christian classics", icon: Sparkles },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            aria-pressed={tab === id}
            className={`flex flex-1 items-center justify-center gap-2 rounded-full px-3 py-2.5 text-[11px] font-semibold transition-colors ${
              tab === id
                ? "bg-[#1c1917] text-[#faf7f2]"
                : "text-[#7c7166] hover:text-[#1c1917]"
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      <div className="mb-4 flex items-center gap-2.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
        <Search className="h-4 w-4 text-mu" aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tab === "classics" ? "Search the Christian classics" : "Search church resources"}
          aria-label={tab === "classics" ? "Search the Christian classics" : "Search church resources"}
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

      {tab === "church" ? (
        <section aria-label="Church resources and study guides">
          {churchState === "loading" ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-[236px] animate-pulse rounded-[22px] bg-[rgba(25,21,16,0.05)]" />
              ))}
            </div>
          ) : churchState === "error" ? (
            <EmptyState
              icon={BookOpen}
              title="The church library didn’t load"
              hint={churchError}
              action={
                <button type="button" className="pill-btn mt-2" onClick={loadChurch}>
                  Try again
                </button>
              }
            />
          ) : churchFiltered.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title={churchBooks.length ? "Nothing matches that search" : "Nothing published yet"}
              hint={
                churchBooks.length
                  ? "Try another word or clear your search."
                  : "The church office publishes study guides and books here."
              }
            />
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {churchFiltered.map((book) => {
                const saved = !!progressMap[progressKey("church", book.id)]?.is_bookmarked;
                return (
                  <div key={book.id} className="glass group relative overflow-hidden p-3">
                    <div className="absolute right-4 top-4 z-10">
                      <BookmarkButton
                        saved={saved}
                        title={book.title}
                        onClick={() =>
                          save({
                            source: "church",
                            book_id: book.id,
                            title: book.title,
                            author: book.author,
                            cover_url: book.cover_url,
                            read_url: book.file_url,
                          })
                        }
                      />
                    </div>
                    <Link
                      to="/library/$itemId"
                      params={{ itemId: book.id }}
                      className="block no-underline"
                    >
                      <div className="mb-3 h-[132px] w-full">
                        <BookCover src={book.cover_url} title={book.title} className="h-full w-full" />
                      </div>
                      <p className="line-clamp-2 text-[12.5px] font-semibold text-[hsl(var(--foreground))]">
                        {book.title}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-mu">{book.author}</p>
                      <span className="tag mt-2 inline-block">{book.category || "Study Guide"}</span>
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <section aria-label="Christian classics">
          <div className="no-scrollbar -mx-[18px] mb-4 flex gap-2 overflow-x-auto px-[18px] md:mx-0 md:px-0">
            {CLASSIC_FILTERS.map((option) => (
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

          {classicsState === "loading" ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <div key={i} className="h-[236px] animate-pulse rounded-[22px] bg-[rgba(25,21,16,0.05)]" />
              ))}
            </div>
          ) : classicsState === "error" ? (
            <EmptyState
              icon={BookOpen}
              title="The classics didn’t load"
              hint={classicsError}
              action={
                <button type="button" className="pill-btn mt-2" onClick={() => loadClassics(true)}>
                  Try again
                </button>
              }
            />
          ) : classics.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title="No classics match that search"
              hint="Try another word, or pick one of the quick filters above."
            />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                {pageBooks.map((book) => {
                  const saved = !!progressMap[progressKey("gutendex", book.external_id)]?.is_bookmarked;
                  return (
                    <div key={book.external_id} className="glass group relative overflow-hidden p-3">
                      <div className="absolute right-4 top-4 z-10">
                        <BookmarkButton
                          saved={saved}
                          title={book.title}
                          onClick={() =>
                            save({
                              source: "gutendex",
                              book_id: book.external_id,
                              title: book.title,
                              author: book.author,
                              cover_url: book.cover_url,
                              read_url: book.read_url,
                            })
                          }
                        />
                      </div>
                      <Link
                        to="/library/classic/$bookId"
                        params={{ bookId: book.external_id }}
                        onClick={() => rememberBook(book)}
                        className="block no-underline"
                      >
                        <div className="mb-3 h-[132px] w-full">
                          <BookCover src={book.cover_url} title={book.title} className="h-full w-full" />
                        </div>
                        <p className="line-clamp-2 text-[12.5px] font-semibold text-[hsl(var(--foreground))]">
                          {book.title}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-mu">{book.author}</p>
                        <span className="tag mt-2 inline-block">Public domain</span>
                      </Link>
                    </div>
                  );
                })}
              </div>

              <div className="mt-5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="pill-btn disabled:opacity-40"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, Math.min(p, pageCount) - 1))}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous
                </button>
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mu">
                  Page {currentPage} of {pageCount} · {classics.length.toLocaleString("en-ZA")} books
                </span>
                <button
                  type="button"
                  className="pill-btn disabled:opacity-40"
                  disabled={currentPage >= pageCount}
                  onClick={() => setPage((p) => Math.min(pageCount, Math.min(p, pageCount) + 1))}
                >
                  Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
