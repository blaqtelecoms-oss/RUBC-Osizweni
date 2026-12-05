import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Bookmark } from "lucide-react";
import BookCover from "@/components/library/BookCover";
import { supabase } from "@/lib/supabase";
import { listReadingProgress } from "@/lib/readingProgress";
import { fetchCatalog } from "@/lib/gutendex";

export function readerLink(row) {
  if (row.source === "church") {
    return { to: "/library/$itemId", params: { itemId: row.book_id } };
  }
  return {
    to: "/library/classic/$bookId",
    params: { bookId: row.book_id },
    search: { page: row.current_page || 1 },
  };
}

function ProgressBar({ percent, className = "" }) {
  return (
    <span
      className={`block h-1.5 w-full overflow-hidden rounded-full bg-[rgba(28,25,23,0.1)] ${className}`}
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span
        className="block h-full rounded-full bg-[#ff6600]"
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
      />
    </span>
  );
}

/** The "Continue reading" strip at the top of the Library page. */
export function ContinueReadingBanner() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    listReadingProgress(supabase)
      .then((all) => {
        if (!alive) return;
        setRows(all.filter((row) => row.progress_percent > 0 && row.progress_percent < 100));
      })
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  if (loading) {
    return (
      <div
        className="mb-5 h-[104px] animate-pulse rounded-[18px] border border-[var(--line)] bg-[var(--surface-2)]"
        aria-hidden="true"
      />
    );
  }
  if (!rows.length) return null;

  return (
    <section className="mb-5" aria-label="Continue reading">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-[9px] font-semibold uppercase tracking-[0.28em] text-mu">
          Continue reading
        </h2>
        <span className="text-[10px] text-mu">{rows.length} in progress</span>
      </div>
      <div className="no-scrollbar -mx-[18px] flex gap-3 overflow-x-auto px-[18px] md:mx-0 md:px-0">
        {rows.map((row) => (
          <div
            key={row.id}
            className="flex w-[268px] flex-none items-center gap-3 rounded-[18px] border border-[var(--line)] bg-[#faf7f2] p-3"
          >
            <BookCover src={row.cover_url} title={row.title} className="h-[62px] w-[44px] flex-none" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-serifd text-[14px] leading-tight text-[#1c1917]">
                {row.title}
              </p>
              <p className="mt-0.5 truncate text-[10.5px] text-[#7c7166]">{row.author}</p>
              <div className="mt-2 flex items-center gap-2">
                <ProgressBar percent={row.progress_percent} className="flex-1" />
                <span className="flex-none text-[9.5px] font-semibold text-[#7c7166]">
                  {row.progress_percent}%
                </span>
              </div>
            </div>
            <Link
              to={readerLink(row).to}
              params={readerLink(row).params}
              search={readerLink(row).search}
              className="flex-none rounded-full bg-[#1c1917] px-3 py-2 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#faf7f2] no-underline transition-colors hover:bg-[#33302c]"
            >
              Resume
            </Link>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The Library card on Home: the most recently read book, with its progress. */
export function HomeContinueReading() {
  const [row, setRow] = useState(null);
  const [fallback, setFallback] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;

    async function load() {
      let latest = null;
      try {
        const { data } = await supabase
          .from("book_reading_progress")
          .select("*")
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        latest = data || null;
      } catch {
        latest = null;
      }
      if (!alive) return;
      if (latest) {
        setRow(latest);
        setLoading(false);
        return;
      }

      // No history yet: a featured church book, then any church book, then a classic.
      try {
        const { data } = await supabase
          .from("church_library_books")
          .select("id,title,author,cover_url")
          .order("is_featured", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(1);
        if (data && data[0]) {
          if (!alive) return;
          setFallback({
            title: data[0].title,
            author: data[0].author,
            cover_url: data[0].cover_url,
            to: { to: "/library/$itemId", params: { itemId: data[0].id } },
            label: "Featured",
          });
          setLoading(false);
          return;
        }
      } catch {
        // fall through to the classic
      }

      try {
        const catalog = await fetchCatalog({ search: "A Commentary on the Epistle to the Ephesians" });
        const book = catalog.books[0];
        if (book && alive) {
          setFallback({
            title: book.title,
            author: book.author,
            cover_url: book.cover_url,
            to: { to: "/library/classic/$bookId", params: { bookId: book.external_id } },
            label: "From the classics",
          });
        }
      } catch {
        // The Library link below still works.
      }
      if (alive) setLoading(false);
    }

    load();
    return () => {
      alive = false;
    };
  }, []);

  if (loading) {
    return (
      <div
        className="h-[78px] animate-pulse rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)]"
        aria-hidden="true"
      />
    );
  }

  if (!row && !fallback) {
    return (
      <p className="rounded-[12px] border border-dashed border-[var(--line)] px-4 py-4 text-[12px] leading-relaxed text-mu">
        Nothing read yet — pick a classic or a study guide.{" "}
        <Link to="/library" className="text-[var(--brand)] underline">
          Open the Library
        </Link>
      </p>
    );
  }

  const shown = row
    ? {
        title: row.title,
        author: row.author,
        cover_url: row.cover_url,
        to: readerLink(row),
        label: `${row.progress_percent}% read`,
        percent: row.progress_percent,
      }
    : { ...fallback, percent: 0 };

  return (
    <Link
      {...shown.to}
      className="group flex items-center gap-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] p-3 no-underline transition-colors hover:border-[rgba(138,106,52,0.4)]"
    >
      <span className="block h-[62px] w-[44px] flex-none">
        <BookCover src={shown.cover_url} title={shown.title} className="h-full w-full" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-serifd text-[15px] leading-tight text-ink">
          {shown.title}
        </span>
        <span className="mt-0.5 block truncate text-[10.5px] text-mu">{shown.author}</span>
        {row ? (
          <span className="mt-1.5 flex items-center gap-2">
            <ProgressBar percent={shown.percent} className="max-w-[110px]" />
            <span className="text-[8.5px] font-semibold uppercase tracking-[0.18em] text-mu">
              {shown.label}
            </span>
          </span>
        ) : (
          <span className="mt-1 block text-[8.5px] font-semibold uppercase tracking-[0.2em] text-mu">
            {shown.label}
          </span>
        )}
      </span>
      <ArrowRight className="h-4 w-4 flex-none text-[var(--brand)]" aria-hidden="true" />
    </Link>
  );
}

/** The member's saved books, shown under the continue-reading strip. */
export function SavedBooks({ rows, onOpen }) {
  if (!rows.length) return null;
  return (
    <section className="mb-5" aria-label="Saved books">
      <h2 className="mb-2 flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.28em] text-mu">
        <Bookmark className="h-3 w-3" aria-hidden="true" /> Saved
      </h2>
      <div className="no-scrollbar -mx-[18px] flex gap-2.5 overflow-x-auto px-[18px] md:mx-0 md:px-0">
        {rows.map((row) => (
          <Link
            key={row.id}
            {...onOpen(row)}
            className="flex w-[176px] flex-none items-center gap-2.5 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-2.5 no-underline"
          >
            <BookCover src={row.cover_url} title={row.title} className="h-[46px] w-[33px] flex-none" />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 block text-[11px] font-semibold leading-tight text-ink">
                {row.title}
              </span>
              <span className="mt-0.5 block truncate text-[9.5px] text-mu">{row.author}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export { ProgressBar };
export default ContinueReadingBanner;
