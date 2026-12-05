import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Moon,
  Sun,
} from "lucide-react";
import { toast } from "sonner";
import EmptyState from "@/components/shell/EmptyState";
import BookCover from "@/components/library/BookCover";
import { supabase } from "@/lib/supabase";
import { downloadPdf, fetchBookText, fetchClassicBook, paginateText } from "@/lib/gutendex";
import { getReadingProgress, saveReadingProgress } from "@/lib/readingProgress";

export const Route = createFileRoute("/_authed/library/classic/$bookId")({
  validateSearch: (search) => ({
    page: search.page ? Number(search.page) : undefined,
  }),
  head: () => ({ meta: [{ title: "Reader — Rise-Up Bible Church" }] }),
  component: ClassicReader,
});

const SIZES = { s: 16, m: 18, l: 21 };

const THEMES = {
  cream: {
    page: "#FAF7F2",
    text: "#1C1917",
    muted: "#7c7166",
    border: "rgba(28,25,23,0.12)",
    chrome: "#ffffff",
  },
  charcoal: {
    page: "#1C1917",
    text: "#FAF7F2",
    muted: "#b9b0a4",
    border: "rgba(250,247,242,0.16)",
    chrome: "#141210",
  },
};

function readPref(key, fallback) {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function ClassicReader() {
  const { bookId } = Route.useParams();
  const search = Route.useSearch();
  const initialPage = useRef(Number(search.page) || 0);

  const [book, setBook] = useState(null);
  const [pages, setPages] = useState([]);
  const [fullText, setFullText] = useState("");
  const [page, setPage] = useState(1);
  const [state, setState] = useState("loading");
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [size, setSize] = useState("m");
  const [theme, setTheme] = useState("cream");

  useEffect(() => {
    setSize(readPref("rubc-reader-size", "m"));
    setTheme(readPref("rubc-reader-theme", "cream"));
  }, []);

  useEffect(() => {
    let alive = true;
    setState("loading");
    setError(null);
    setBook(null);
    setPages([]);
    setFullText("");

    (async () => {
      try {
        // Read progress first: it also carries this book's details, which lets the
        // reader open without waiting on the catalogue's slow single-book endpoint.
        let progress = null;
        try {
          progress = await getReadingProgress(supabase, "gutendex", bookId);
        } catch {
          // Progress is optional — the book still opens.
        }

        const classic = await fetchClassicBook(bookId, progress);
        const text = await fetchBookText(classic.read_url);
        const split = paginateText(text);
        if (!split.length) throw new Error("That edition has no readable pages.");

        const wanted = initialPage.current || progress?.current_page || 1;
        const index = Math.min(Math.max(Number(wanted) - 1, 0), split.length - 1);

        if (!alive) return;
        setBook(classic);
        setPages(split);
        setFullText(text);
        setPage(index + 1);
        setSaved(!!progress?.is_bookmarked);
        setState("ready");
      } catch (err) {
        if (!alive) return;
        setError(err?.message || "We couldn’t open this book.");
        setState("error");
      }
    })();

    return () => {
      alive = false;
    };
  }, [bookId]);

  const progressPercent = pages.length ? Math.round((page / pages.length) * 100) : 0;

  // Save the page the reader is on, a moment after they stop turning pages.
  useEffect(() => {
    if (state !== "ready" || !book || !pages.length) return undefined;
    const timer = setTimeout(() => {
      saveReadingProgress(
        supabase,
        {
          source: "gutendex",
          book_id: book.external_id,
          title: book.title,
          author: book.author,
          cover_url: book.cover_url,
          read_url: book.read_url,
        },
        {
          current_page: page,
          total_pages: pages.length,
          progress_percent: progressPercent,
        },
      ).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [page, state, book, pages.length, progressPercent]);

  useEffect(() => {
    if (state === "ready") window.scrollTo({ top: 0, behavior: "smooth" });
  }, [page, state]);

  const changeSize = (next) => {
    setSize(next);
    try {
      window.localStorage.setItem("rubc-reader-size", next);
    } catch {
      // Preference only.
    }
  };

  const changeTheme = (next) => {
    setTheme(next);
    try {
      window.localStorage.setItem("rubc-reader-theme", next);
    } catch {
      // Preference only.
    }
  };

  const onDownload = () => {
    if (!book || !fullText) return;
    downloadPdf(book.title, book.author, fullText);
    toast("PDF saved to your device");
  };

  const onBookmark = async () => {
    if (!book) return;
    const next = !saved;
    setSaved(next);
    try {
      await saveReadingProgress(
        supabase,
        {
          source: "gutendex",
          book_id: book.external_id,
          title: book.title,
          author: book.author,
          cover_url: book.cover_url,
          read_url: book.read_url,
        },
        { is_bookmarked: next },
      );
      toast(next ? "Saved to your reading list" : "Removed from saved books");
    } catch {
      setSaved(!next);
      toast("Couldn’t update your saved books.");
    }
  };

  const palette = THEMES[theme] || THEMES.cream;

  if (state === "loading") {
    return (
      <div>
        <div className="mb-4 h-[64px] animate-pulse rounded-[18px] bg-[rgba(25,21,16,0.05)]" />
        <div className="h-[62vh] animate-pulse rounded-[22px] bg-[rgba(25,21,16,0.05)]" aria-label="Opening the book" />
      </div>
    );
  }

  if (state === "error") {
    return (
      <EmptyState
        icon={BookOpen}
        title="We couldn’t open this book"
        hint={error}
        action={
          <Link to="/library" className="pill-btn mt-2">
            Back to the library
          </Link>
        }
      />
    );
  }

  return (
    <div>
      <div className="mb-3 flex items-start gap-3">
        <Link to="/library" className="icon-btn no-underline" aria-label="Back to the library">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-[9px] font-semibold uppercase tracking-[0.24em] text-[var(--brand)]">
            Christian classic
          </p>
          <h1 className="h-display line-clamp-2 text-[22px] leading-tight text-ink lg:text-[26px]">
            {book.title}
          </h1>
          <p className="truncate text-[11.5px] text-mu">{book.author}</p>
        </div>
        <BookCover src={book.cover_url} title={book.title} className="hidden h-[74px] w-[52px] flex-none sm:block" />
        <button
          type="button"
          onClick={onBookmark}
          aria-pressed={saved}
          aria-label={saved ? "Remove from saved books" : "Save this book"}
          className={`flex h-10 w-10 flex-none items-center justify-center rounded-full border transition-colors ${
            saved
              ? "border-[#ff6600] bg-[#ff6600] text-white"
              : "border-[var(--line)] text-[var(--brand)] hover:border-[var(--brand)]"
          }`}
        >
          <Bookmark className={`h-4 w-4 ${saved ? "fill-current" : ""}`} aria-hidden="true" />
        </button>
      </div>

      <div
        className="mb-3 flex flex-wrap items-center gap-2 rounded-full border px-3 py-2"
        style={{ borderColor: palette.border, background: palette.chrome }}
      >
        <span className="text-[9px] font-semibold uppercase tracking-[0.16em]" style={{ color: palette.muted }}>
          Text
        </span>
        <div className="flex items-center gap-1">
          {Object.keys(SIZES).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => changeSize(key)}
              aria-pressed={size === key}
              aria-label={`Text size ${key.toUpperCase()}`}
              className="flex h-8 w-8 items-center justify-center rounded-full border text-[11px] font-bold transition-colors"
              style={{
                borderColor: size === key ? "#ff6600" : palette.border,
                background: size === key ? "#ff6600" : "transparent",
                color: size === key ? "#ffffff" : palette.text,
              }}
            >
              {key.toUpperCase()}
            </button>
          ))}
        </div>

        <span className="mx-1 h-5 w-px" style={{ background: palette.border }} aria-hidden="true" />

        <button
          type="button"
          onClick={() => changeTheme(theme === "cream" ? "charcoal" : "cream")}
          aria-pressed={theme === "charcoal"}
          className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[10px] font-semibold"
          style={{ borderColor: palette.border, color: palette.text }}
        >
          {theme === "cream" ? (
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Sun className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {theme === "cream" ? "Dark charcoal" : "Warm cream"}
        </button>

        <button
          type="button"
          onClick={onDownload}
          disabled={!fullText}
          className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[10px] font-semibold disabled:opacity-40"
          style={{ borderColor: palette.border, color: palette.text }}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download
        </button>

        <span className="ml-auto text-[10px] font-semibold" style={{ color: palette.muted }}>
          {progressPercent}%
        </span>
      </div>

      <article
        className="rounded-[22px] border p-5 shadow-[0_24px_50px_-40px_rgba(28,25,23,0.6)] md:p-8"
        style={{ background: palette.page, borderColor: palette.border, color: palette.text }}
      >
        <p
          className="whitespace-pre-line font-serifd"
          style={{ fontSize: `${SIZES[size]}px`, lineHeight: 1.75 }}
        >
          {pages[page - 1]}
        </p>
      </article>

      <div className="mt-4">
        <div
          className="mb-3 h-1.5 w-full overflow-hidden rounded-full"
          style={{ background: palette.border }}
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Reading progress"
        >
          <span
            className="block h-full rounded-full bg-[#ff6600] transition-[width]"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            className="pill-btn disabled:opacity-40"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous
          </button>
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mu">
            Page {page} of {pages.length}
          </span>
          <button
            type="button"
            className="pill-btn disabled:opacity-40"
            disabled={page >= pages.length}
            onClick={() => setPage((p) => Math.min(pages.length, p + 1))}
          >
            Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
