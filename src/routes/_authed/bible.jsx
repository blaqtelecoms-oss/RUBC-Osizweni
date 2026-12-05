import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Highlighter,
  Pause,
  Play,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import EmptyState from "@/components/shell/EmptyState";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useList } from "@/lib/useList";
import { BOOKS, BIBLE, DEFAULT_PASSAGE, chaptersOf, versesOf } from "@/lib/bible";

export const Route = createFileRoute("/_authed/bible")({
  validateSearch: (search) => ({
    book: typeof search.book === "string" ? search.book : undefined,
    chapter: search.chapter ? Number(search.chapter) : undefined,
  }),
  head: () => ({ meta: [{ title: "Bible — Rise-Up Bible Church" }] }),
  component: BiblePage,
});

const RATES = [0.8, 1, 1.25];

function BiblePage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { user } = useAuth();

  const book = search.book && BIBLE[search.book] ? search.book : DEFAULT_PASSAGE.book;
  const availableChapters = chaptersOf(book);
  const chapter = search.chapter && BIBLE[book][search.chapter] ? Number(search.chapter) : availableChapters[0];
  const verses = useMemo(() => versesOf(book, chapter), [book, chapter]);

  const [fontSize, setFontSize] = useState(19);
  const [rate, setRate] = useState(1);
  const [speaking, setSpeaking] = useState(false);
  const [speakingVerse, setSpeakingVerse] = useState(null);

  const highlights = useList("BibleHighlight", {}, { sort: "-created_date" });
  const chapterHighlights = highlights.items.filter(
    (h) => h.book === book && Number(h.chapter) === Number(chapter),
  );

  // Remember the last chapter read.
  useEffect(() => {
    try {
      if (!search.book) {
        const last = localStorage.getItem("ph-bible-last");
        if (last) {
          const parsed = JSON.parse(last);
          if (BIBLE[parsed.book]?.[parsed.chapter]) {
            navigate({ to: "/bible", search: parsed, replace: true });
            return;
          }
        }
      }
      localStorage.setItem("ph-bible-last", JSON.stringify({ book, chapter }));
    } catch {
      // private mode — remembering the chapter is optional
    }
  }, [book, chapter, search.book, navigate]);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem("ph-bible-fs"));
      if (saved >= 15 && saved <= 27) setFontSize(saved);
    } catch {
      // ignore
    }
  }, []);

  const changeFontSize = (next) => {
    const clamped = Math.max(15, Math.min(27, next));
    setFontSize(clamped);
    try {
      localStorage.setItem("ph-bible-fs", String(clamped));
    } catch {
      // ignore
    }
  };

  const stopSpeaking = () => {
    if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
    setSpeaking(false);
    setSpeakingVerse(null);
  };

  useEffect(() => stopSpeaking, []);
  useEffect(() => {
    stopSpeaking();
  }, [book, chapter]);

  const toggleSpeak = () => {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      toast("Read-aloud isn’t supported in this browser.", {
        description: "Try Chrome, Safari or Edge on a device with sound.",
      });
      return;
    }
    if (speaking) {
      stopSpeaking();
      return;
    }
    const offsets = [];
    let cursor = 0;
    verses.forEach((v) => {
      offsets.push({ verse: v.n, start: cursor, end: cursor + v.text.length });
      cursor += v.text.length + 1;
    });
    const utter = new SpeechSynthesisUtterance(verses.map((v) => v.text).join(" "));
    utter.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    const preferred = user?.settings?.tts_voice;
    const match = preferred ? voices.find((v) => v.name === preferred) : null;
    if (match) utter.voice = match;
    utter.onboundary = (event) => {
      const found = offsets.find((o) => event.charIndex >= o.start && event.charIndex <= o.end);
      if (found) setSpeakingVerse(found.verse);
    };
    utter.onend = () => {
      setSpeaking(false);
      setSpeakingVerse(null);
    };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    setSpeaking(true);
  };

  const goToChapter = (nextBook, nextChapter) => {
    stopSpeaking();
    navigate({ to: "/bible", search: { book: nextBook, chapter: nextChapter } });
  };

  const toggleHighlight = async (verseNumber) => {
    const existing = chapterHighlights.find((h) => Number(h.verse) === verseNumber);
    try {
      if (existing) {
        await base44.entities.BibleHighlight.delete(existing.id);
      } else {
        await base44.entities.BibleHighlight.create({
          translation: "KJV",
          book,
          chapter: Number(chapter),
          verse: verseNumber,
        });
      }
      highlights.reload();
    } catch {
      toast("Couldn’t save that highlight.");
    }
  };

  const chapterIndex = availableChapters.indexOf(Number(chapter));
  const prevChapter =
    chapterIndex > 0
      ? { book, chapter: availableChapters[chapterIndex - 1] }
      : (() => {
          const i = BOOKS.indexOf(book);
          const prevBook = BOOKS[i - 1];
          if (!prevBook) return null;
          const list = chaptersOf(prevBook);
          return { book: prevBook, chapter: list[list.length - 1] };
        })();
  const nextChapter =
    chapterIndex < availableChapters.length - 1
      ? { book, chapter: availableChapters[chapterIndex + 1] }
      : (() => {
          const i = BOOKS.indexOf(book);
          const nextBook = BOOKS[i + 1];
          if (!nextBook) return null;
          return { book: nextBook, chapter: chaptersOf(nextBook)[0] };
        })();

  const chips = (
    <div className="no-scrollbar -mx-[18px] flex gap-2 overflow-x-auto px-[18px] pb-1 lg:mx-0 lg:flex-wrap lg:px-0">
      {availableChapters.map((c) => (
        <button
          key={c}
          type="button"
          data-on={Number(chapter) === c}
          className="chip"
          onClick={() => goToChapter(book, c)}
          aria-pressed={Number(chapter) === c}
        >
          {book} {c}
        </button>
      ))}
    </div>
  );

  const reader = (
    <div className="tts mt-1 flex items-center gap-3 rounded-full border border-[var(--line)] bg-[var(--surface)] py-2 pl-4 pr-2" style={{ marginTop: 12 }}>
      <div className="min-w-0 flex-1">
        <p className="text-[11.5px] font-semibold text-ink">Read aloud</p>
        <p className="truncate text-[10.5px] text-mu">
          {book} {chapter} · {verses.length} verses
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
          setRate(next);
          if (speaking) {
            stopSpeaking();
          }
        }}
        className="chip"
        aria-label={`Reading speed ${rate} times. Change speed`}
      >
        {rate}x
      </button>
      <button
        type="button"
        onClick={toggleSpeak}
        className="flex h-11 w-11 items-center justify-center rounded-full bg-ink text-[#faf7ef] transition-colors hover:bg-[#1c1c1c]"
        aria-label={speaking ? "Pause reading aloud" : "Read this chapter aloud"}
      >
        {speaking ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </button>
    </div>
  );

  return (
    <div>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8">
        <div className="min-w-0">
          <div className="mb-3 flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-mu">
                King James Version
              </p>
              <h1 className="gold-title h-display truncate text-[38px] leading-none lg:text-[46px]">
                {book} {chapter}
              </h1>
            </div>
            <button
              type="button"
              onClick={() => changeFontSize(fontSize - 2)}
              className="icon-btn text-[11px] font-bold"
              aria-label="Smaller text"
            >
              A-
            </button>
            <button
              type="button"
              onClick={() => changeFontSize(fontSize + 2)}
              className="icon-btn text-[13px] font-bold"
              aria-label="Larger text"
            >
              A+
            </button>
          </div>

          <div className="mb-3 flex items-center gap-2">
            <label className="sr-only" htmlFor="bible-book">
              Book
            </label>
            <select
              id="bible-book"
              value={book}
              onChange={(e) => goToChapter(e.target.value, chaptersOf(e.target.value)[0])}
              className="ph-input max-w-[190px] py-2.5 text-[12px]"
            >
              {BOOKS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!prevChapter}
              onClick={() => prevChapter && goToChapter(prevChapter.book, prevChapter.chapter)}
              className="icon-btn disabled:opacity-40"
              aria-label="Previous chapter"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!nextChapter}
              onClick={() => nextChapter && goToChapter(nextChapter.book, nextChapter.chapter)}
              className="icon-btn disabled:opacity-40"
              aria-label="Next chapter"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="lg:hidden">{chips}</div>
          <div className="lg:hidden">{reader}</div>

          <div className="ivory-page mt-3" style={{ fontSize: `${fontSize}px` }}>
            <div className="mb-3 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#8a755a]">
              <span>{book}</span>
              <span>Chapter {chapter}</span>
            </div>
            {verses.length === 0 ? (
              <p className="text-[14px] text-mu">
                This chapter isn’t in the bundled reading set yet.
              </p>
            ) : (
              verses.map((v) => {
                const isHighlighted = chapterHighlights.some((h) => Number(h.verse) === v.n);
                return (
                  <p
                    key={v.n}
                    className="mb-2 cursor-pointer rounded-[8px] px-1.5 py-0.5 leading-[1.7] transition-colors"
                    style={{
                      background: isHighlighted
                        ? "rgba(224,173,85,0.38)"
                        : speakingVerse === v.n
                          ? "rgba(168,112,29,0.18)"
                          : "transparent",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleHighlight(v.n)}
                      className="mr-2 align-top text-[10px] font-bold text-gold"
                      aria-label={`${isHighlighted ? "Remove highlight from" : "Highlight"} ${book} ${chapter} verse ${v.n}`}
                      aria-pressed={isHighlighted}
                    >
                      {v.n}
                    </button>
                    {v.text}
                  </p>
                );
              })
            )}
          </div>
        </div>

        {/* Desktop right panel */}
        <aside className="mt-6 hidden self-start lg:sticky lg:top-6 lg:mt-0 lg:block">
          <div className="glass p-4">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-mu">Passages</p>
            {chips}
            {reader}
            <div className="mt-4 flex items-center justify-between rounded-[16px] border border-[var(--ln)] px-3 py-2.5">
              <span className="text-[12px] text-cream">Text size</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => changeFontSize(fontSize - 2)}
                  className="chip !px-3"
                  aria-label="Smaller text"
                >
                  A-
                </button>
                <span className="w-6 text-center text-[11px] text-mu">{fontSize}</span>
                <button
                  type="button"
                  onClick={() => changeFontSize(fontSize + 2)}
                  className="chip !px-3"
                  aria-label="Larger text"
                >
                  A+
                </button>
              </div>
            </div>
          </div>

          <div className="glass mt-4 p-4">
            <div className="mb-2 flex items-center gap-2">
              <Highlighter className="h-4 w-4 text-gold" aria-hidden="true" />
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-mu">
                Highlights
              </p>
            </div>
            {highlights.loading ? (
              <p className="text-[12px] text-mu">Loading…</p>
            ) : chapterHighlights.length === 0 ? (
              <p className="text-[12px] text-mu">
                Tap a verse number to highlight it — your highlights are saved here.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {chapterHighlights
                  .sort((a, b) => a.verse - b.verse)
                  .map((h) => (
                    <li key={h.id} className="text-[12px] text-cream">
                      <span className="text-gold">
                        {h.book} {h.chapter}:{h.verse}
                      </span>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      <div className="mt-4 flex items-center justify-between lg:hidden">
        <button
          type="button"
          disabled={!prevChapter}
          onClick={() => prevChapter && goToChapter(prevChapter.book, prevChapter.chapter)}
          className="pill-btn disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous
        </button>
        <button
          type="button"
          disabled={!nextChapter}
          onClick={() => nextChapter && goToChapter(nextChapter.book, nextChapter.chapter)}
          className="pill-btn disabled:opacity-40"
        >
          Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {highlights.error ? (
        <div className="mt-4">
          <EmptyState
            icon={BookOpen}
            title="Highlights didn’t load"
            hint={highlights.error}
            action={
              <button type="button" className="pill-btn mt-2" onClick={highlights.reload}>
                Try again
              </button>
            }
          />
        </div>
      ) : null}

      <p className="mt-4 flex items-center gap-2 text-[10.5px] text-mu">
        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
        King James Version, public domain. Tap a verse number to highlight it.
      </p>
    </div>
  );
}