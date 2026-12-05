import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, BookOpenCheck, ChevronLeft, ChevronRight } from "lucide-react";
import EmptyState from "@/components/shell/EmptyState";
import PageTitle from "@/components/shell/PageTitle";
import { fetchBooks, fetchChapter } from "@/lib/bible";
import { DEFAULT_COMMENTARY, fetchCommentaries, fetchCommentaryNotes } from "@/lib/studyBible";

export const Route = createFileRoute("/_authed/library/study-bible")({
  head: () => ({ meta: [{ title: "Study Bible — Rise-Up Bible Church" }] }),
  component: StudyBiblePage,
});

const START = { book: "JHN", chapter: 1 };

function StudyBiblePage() {
  const [books, setBooks] = useState([]);
  const [bookId, setBookId] = useState(START.book);
  const [chapter, setChapter] = useState(START.chapter);

  const [commentaries, setCommentaries] = useState([]);
  const [commentaryId, setCommentaryId] = useState(DEFAULT_COMMENTARY);
  const [showNotes, setShowNotes] = useState(true);

  const [verses, setVerses] = useState([]);
  const [textState, setTextState] = useState("loading");
  const [textError, setTextError] = useState(null);

  const [notes, setNotes] = useState({});
  const [notesMissing, setNotesMissing] = useState(false);
  const [notesState, setNotesState] = useState("loading");

  // The 66 books and their chapter counts.
  useEffect(() => {
    let alive = true;
    fetchBooks()
      .then((list) => {
        if (!alive) return;
        setBooks(list);
        if (list.length && !list.some((book) => book.id === START.book)) {
          setBookId(list[0].id);
          setChapter(1);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // The commentaries the Free Use Bible API offers.
  useEffect(() => {
    let alive = true;
    fetchCommentaries()
      .then((list) => alive && setCommentaries(list))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // The chapter itself, in the King James Version.
  useEffect(() => {
    let alive = true;
    setTextState("loading");
    setTextError(null);
    fetchChapter(bookId, chapter)
      .then((list) => {
        if (!alive) return;
        setVerses(list);
        setTextState("ready");
      })
      .catch((error) => {
        if (!alive) return;
        setTextError(error.message);
        setTextState("error");
      });
    return () => {
      alive = false;
    };
  }, [bookId, chapter]);

  // The chosen commentary for the same chapter.
  useEffect(() => {
    let alive = true;
    setNotesState("loading");
    setNotes({});
    setNotesMissing(false);
    fetchCommentaryNotes(commentaryId, bookId, chapter)
      .then((result) => {
        if (!alive) return;
        setNotes(result.notes);
        setNotesMissing(result.missing);
        setNotesState("ready");
      })
      .catch(() => {
        if (!alive) return;
        setNotes({});
        setNotesState("error");
      });
    return () => {
      alive = false;
    };
  }, [commentaryId, bookId, chapter]);

  const currentBook = books.find((book) => book.id === bookId);
  const chapterCount = currentBook?.chapters || 1;
  const commentaryName =
    commentaries.find((commentary) => commentary.id === commentaryId)?.name || "Commentary";
  const noteCount = useMemo(() => Object.keys(notes).length, [notes]);

  const goToChapter = (next) => {
    if (next < 1 || next > chapterCount) return;
    setChapter(next);
  };

  return (
    <div>
      <div className="mb-3">
        <Link
          to="/library"
          className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-mu no-underline hover:text-[var(--brand)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Library
        </Link>
      </div>

      <PageTitle
        eyebrow="Members portal"
        title="Study Bible"
        subtitle="The King James text with classic commentary alongside it"
      />

      <div className="mb-3 rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="study-book">
            Book
          </label>
          <select
            id="study-book"
            value={bookId}
            onChange={(e) => {
              setBookId(e.target.value);
              setChapter(1);
            }}
            className="ph-input max-w-[190px] py-2.5 text-[12px]"
            disabled={!books.length}
          >
            {books.length ? (
              books.map((book) => (
                <option key={book.id} value={book.id}>
                  {book.name}
                </option>
              ))
            ) : (
              <option value={bookId}>Loading…</option>
            )}
          </select>

          <label className="sr-only" htmlFor="study-chapter">
            Chapter
          </label>
          <select
            id="study-chapter"
            value={chapter}
            onChange={(e) => setChapter(Number(e.target.value))}
            className="ph-input max-w-[110px] py-2.5 text-[12px]"
          >
            {Array.from({ length: chapterCount }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                Chapter {n}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => goToChapter(chapter - 1)}
            disabled={chapter <= 1}
            className="icon-btn disabled:opacity-40"
            aria-label="Previous chapter"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => goToChapter(chapter + 1)}
            disabled={chapter >= chapterCount}
            className="icon-btn disabled:opacity-40"
            aria-label="Next chapter"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="study-commentary">
            Commentary
          </label>
          <select
            id="study-commentary"
            value={commentaryId}
            onChange={(e) => setCommentaryId(e.target.value)}
            className="ph-input min-w-0 flex-1 py-2.5 text-[12px]"
          >
            {commentaries.length ? (
              commentaries.map((commentary) => (
                <option key={commentary.id} value={commentary.id}>
                  {commentary.name}
                </option>
              ))
            ) : (
              <option value={commentaryId}>Loading commentaries…</option>
            )}
          </select>
          <button
            type="button"
            onClick={() => setShowNotes((on) => !on)}
            aria-pressed={showNotes}
            className="chip flex-none"
            data-on={showNotes}
          >
            {showNotes ? "Commentary on" : "Commentary off"}
          </button>
        </div>
      </div>

      <article className="rounded-[22px] border border-[rgba(28,25,23,0.12)] bg-[#faf7f2] p-5 md:p-7">
        <div className="mb-4 flex items-baseline justify-between border-b border-[rgba(28,25,23,0.1)] pb-3">
          <h1 className="font-serifd text-[22px] leading-tight text-[#1c1917]">
            {currentBook?.name || bookId} {chapter}
          </h1>
          <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-[#8a755a]">
            King James Version
          </span>
        </div>

        {textState === "loading" ? (
          <div className="space-y-2.5" aria-label="Loading the chapter">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-3.5 animate-pulse rounded-full bg-[rgba(28,25,23,0.08)]"
                style={{ width: `${94 - i * 6}%` }}
              />
            ))}
          </div>
        ) : textState === "error" ? (
          <EmptyState
            icon={BookOpenCheck}
            title="We couldn’t open that chapter"
            hint={textError}
            action={
              <button
                type="button"
                className="pill-btn mt-2"
                onClick={() => goToChapter(chapter)}
              >
                Try again
              </button>
            }
          />
        ) : (
          <ol className="space-y-2.5">
            {verses.map((verse) => (
              <li key={verse.n}>
                <p className="font-serifd text-[17px] leading-[1.8] text-[#1c1917]">
                  <sup className="mr-1.5 text-[10px] font-semibold text-[#ff6600]">{verse.n}</sup>
                  {verse.text}
                </p>
                {showNotes && notes[verse.n] ? (
                  <div className="mt-1.5 rounded-r-[10px] border-l-2 border-[#ff6600] bg-[rgba(255,102,0,0.06)] px-3 py-2">
                    <p className="mb-1 text-[8.5px] font-semibold uppercase tracking-[0.16em] text-[#a8500a]">
                      {commentaryName}
                    </p>
                    <p className="font-serifd text-[13.5px] leading-[1.7] text-[#4a4038]">
                      {notes[verse.n]}
                    </p>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        )}

        {notesState === "loading" ? (
          <p className="mt-4 text-[10.5px] uppercase tracking-[0.16em] text-[#8a755a]">
            Loading the commentary…
          </p>
        ) : notesMissing || (!noteCount && textState === "ready") ? (
          <p className="mt-4 rounded-[12px] border border-dashed border-[rgba(28,25,23,0.16)] px-3 py-2.5 text-[12px] text-[#6f6357]">
            {commentaryName} has no notes on {currentBook?.name || bookId}. Choose another commentary
            above.
          </p>
        ) : noteCount && showNotes ? (
          <p className="mt-4 text-[10.5px] uppercase tracking-[0.16em] text-[#8a755a]">
            {noteCount} {noteCount === 1 ? "note" : "notes"} on this chapter
          </p>
        ) : null}
      </article>
    </div>
  );
}
