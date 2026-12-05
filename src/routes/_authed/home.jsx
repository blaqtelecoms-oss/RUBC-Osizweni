import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Bell, BellRing, BookOpen, CalendarDays, NotebookPen } from "lucide-react";
import { toast } from "sonner";
import EmptyState from "@/components/shell/EmptyState";
import SectionHead from "@/components/shell/SectionHead";
import VerseHero from "@/components/member/VerseHero";
import UserAvatar from "@/components/member/UserAvatar";
import QuickActions, { SearchField } from "@/components/member/QuickActions";
import { HomeContinueReading } from "@/components/library/ContinueReading";
import { useAuth } from "@/lib/AuthContext";
import { displayName, firstName, useMemberProfile } from "@/lib/memberProfile";
import { useList } from "@/lib/useList";
import { base44 } from "@/api/base44Client";
import { greeting, isWeekly, nextOccurrence } from "@/lib/format";

export const Route = createFileRoute("/_authed/home")({
  head: () => ({ meta: [{ title: "Home — Rise-Up Bible Church" }] }),
  component: MemberHome
});

const FALLBACK_VERSE = {
  reference: "Psalm 119:105",
  text: "Thy word is a lamp unto my feet, and a light unto my path."
};

function MemberHome() {
  const { user } = useAuth();
  const { profile } = useMemberProfile();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [today, setToday] = useState("");

  useEffect(() => {
    setToday(
      new Date().toLocaleDateString("en-ZA", {
        weekday: "long",
        day: "numeric",
        month: "long"
      })
    );
  }, []);

  const events = useList("Event", {}, { sort: "starts_at", realtime: true });
  const verses = useList("DailyVerse", { active: true }, { realtime: true });
  const library = useList("LibraryItem", { published: true }, { sort: "-created_date", realtime: true });
  const notes = useList("Note", { type: "text" }, { sort: "-updated_date", limit: 50 });

  const todayIso = new Date().toISOString().slice(0, 10);
  const verse =
  verses.items.find((v) => v.date === todayIso) ||
  verses.items.find((v) => v.date && v.date < todayIso) ||
  verses.items[0] ||
  FALLBACK_VERSE;

  const upcoming = useMemo(() => {
    const now = new Date();
    return events.items.
    map((event) => ({ event, when: nextOccurrence(event, now) })).
    filter((row) => row.when && row.when >= new Date(now.getTime() - 3600000)).
    sort((a, b) => a.when - b.when);
  }, [events.items]);

  const nextEvent = upcoming[0];
  const weekly = upcoming.filter((row) => isWeekly(row.event)).slice(0, 2);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return null;
    return {
      books: library.items.
      filter((b) => `${b.title} ${b.author || ""}`.toLowerCase().includes(q)).
      slice(0, 3),
      sermons: events.items.
      filter((e) => `${e.title} ${e.description || ""}`.toLowerCase().includes(q)).
      slice(0, 3),
      notes: notes.items.
      filter((n) => `${n.title} ${n.body || ""}`.toLowerCase().includes(q)).
      slice(0, 3)
    };
  }, [query, library.items, events.items, notes.items]);

  const openVerse = () => {
    const [book, chapter] = verse.reference.replace("Psalm ", "Psalms ").split(":");
    navigate({ to: "/bible", search: { book, chapter: Number(chapter) || 119 } });
  };

  return (
    <div>
      <div className="mb-6 flex items-start justify-between gap-4 border-b border-[var(--line)] pb-5">
        <div className="min-w-0">
          <div className="mb-2.5 flex items-center justify-start">
            <span className="text-left text-[9px] font-semibold uppercase tracking-[0.3em] text-[var(--brand)]">
              {greeting()}
            </span>
          </div>
          <h1 className="h-display truncate text-[29px] leading-[1.04] text-ink lg:text-[38px]">
          {firstName(profile, user)}
          </h1>
          {today ?
          <p className="mt-2.5 text-[9px] font-semibold uppercase tracking-[0.24em] text-mu">
              {today}
            </p> :
          null}
        </div>
        <div className="flex flex-none items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => toast("No new reminders", { description: "Your event reminders will appear here." })}
            className="icon-btn"
            aria-label="Reminders">
            
            <Bell className="h-4 w-4" aria-hidden="true" />
          </button>
          <UserAvatar user={{ ...user, full_name: displayName(profile, user) }} />
        </div>
      </div>

      <SearchField value={query} onChange={setQuery} onSubmit={() => setQuery(query.trim())} />

      {results ?
      <div className="glass mb-4 space-y-2 p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-mu">
            Results for “{query.trim()}”
          </p>
          {results.books.length + results.sermons.length + results.notes.length === 0 ?
        <p className="text-[12px] text-mu">Nothing found. Try a book, sermon or note title.</p> :
        null}
          {results.books.map((b) =>
        <Link
          key={b.id}
          to="/library/$itemId"
          params={{ itemId: b.id }}
          className="flex items-center gap-2 text-[12px] text-cream no-underline hover:text-gold">
          
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> {b.title}
            </Link>
        )}
          {results.sermons.map((e) =>
        <Link
          key={e.id}
          to="/events"
          className="flex items-center gap-2 text-[12px] text-cream no-underline hover:text-gold">
          
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> {e.title}
            </Link>
        )}
          {results.notes.map((n) =>
        <Link
          key={n.id}
          to="/notes"
          className="flex items-center gap-2 text-[12px] text-cream no-underline hover:text-gold">
          
              <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" /> {n.title}
            </Link>
        )}
        </div> :
      null}

      {nextEvent ?
      <div className="glass mb-3 flex items-center gap-3 px-4 py-3.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold text-[hsl(var(--foreground))]">{nextEvent.event.title}</p>
            <p className="truncate text-[11px] text-mu">
              {nextEvent.when.toLocaleString("en-ZA", {
              weekday: "short",
              hour: "2-digit",
              minute: "2-digit",
              hour12: false
            })}
              {nextEvent.event.location ? ` · ${nextEvent.event.location}` : ""}
            </p>
          </div>
          <div className="flex">
            {["AM", "LK", "+8"].map((badge, i) =>
          <i
            key={badge}
            className="ml-[-8px] flex h-[30px] w-[30px] items-center justify-center rounded-full border-2 border-[#ffffff] bg-gradient-to-br from-[#ecd9b4] to-[#b58f54] text-[10px] not-italic font-semibold text-[#221a0c]"
            style={{ zIndex: 3 - i }}>
            
                {badge}
              </i>
          )}
          </div>
        </div> :
      null}

      <VerseHero verse={verse} onOpen={openVerse} />

      {nextEvent ?
      <div className="glass mt-3 flex items-center gap-3 px-4 py-3">
          <BellRing className="h-4 w-4 text-gold" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-semibold text-[hsl(var(--foreground))]">{nextEvent.event.title}</p>
            <p className="text-[11px] text-mu">
              {nextEvent.when.toLocaleDateString("en-ZA", { weekday: "long" })} · reminder ready
            </p>
          </div>
        </div> :
      null}

      {/* Editorial card stack */}
      <section className="card-lux mt-6 p-5">
        <SectionHead label="Quick actions" />
        <QuickActions />

        <SectionHead
          label="Library"
          className="mt-7"
          action={
          <Link
            to="/library"
            className="text-[9px] font-semibold uppercase tracking-[0.18em] text-[var(--brand)] no-underline">
            
              Open
            </Link>
          } />
        
        <HomeContinueReading />

        <SectionHead
          label="This week"
          className="mt-7"
          action={
          <Link
            to="/events"
            className="text-[9px] font-semibold uppercase tracking-[0.18em] text-[var(--brand)] no-underline">
            
              All events
            </Link>
          } />
        
        {weekly.length === 0 ?
        <p className="text-[12px] leading-relaxed text-mu">
            No weekly gatherings on the calendar yet.
          </p> :

        <div>
            {weekly.map((row) =>
          <div key={row.event.id} className="index-row">
                <span className="flex w-8 flex-none flex-col items-start">
                  <span className="font-serifd text-[19px] leading-none text-[var(--brand)]">
                    {row.when.getDate()}
                  </span>
                  <span className="mt-1 text-[8px] font-semibold uppercase tracking-[0.16em] text-mu">
                    {row.when.toLocaleDateString("en-ZA", { month: "short" })}
                  </span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-serifd text-[15px] leading-tight text-ink">
                    {row.event.title}
                  </p>
                  <p className="mt-1 truncate text-[10.5px] text-mu">
                    {row.when.toLocaleDateString("en-ZA", { weekday: "long" })} ·{" "}
                    {row.when.toLocaleTimeString("en-ZA", {
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false
                })}
                  </p>
                </div>
                <Link
              to="/events"
              className="flex-none rounded-full border border-[rgba(138,106,52,0.32)] px-3 py-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-[var(--brand)] no-underline">
              
                  Remind
                </Link>
              </div>
          )}
          </div>
        }
      </section>

      {events.error ?
      <div className="mt-4">
          <EmptyState
          icon={CalendarDays}
          title="The calendar didn’t load"
          hint={events.error}
          action={
          <button type="button" className="pill-btn mt-2" onClick={events.reload}>
                Try again
              </button>
          } />
        
        </div> :
      null}

    </div>);

}