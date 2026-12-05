import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpen, Search } from "lucide-react";
import PageTitle from "@/components/shell/PageTitle";
import EmptyState from "@/components/shell/EmptyState";
import { Image } from "@/components/ui/image";
import { useList } from "@/lib/useList";

export const Route = createFileRoute("/_authed/library/")({
  head: () => ({ meta: [{ title: "Library — Rise-Up Bible Church" }] }),
  component: LibraryPage
});

function Cover({ item }) {
  if (item.cover_url) {
    return (
      <Image
        src={item.cover_url}
        alt={`Cover of ${item.title}`}
        className="h-full w-full rounded-[14px] object-cover"
        fittingType="fill" />);


  }
  return (
    <div className="flex h-full w-full items-center justify-center rounded-[14px] bg-gradient-to-br from-[#e0ad55] to-[#5e3210]">
      <BookOpen className="h-6 w-6 text-[#241504]/70" aria-hidden="true" />
    </div>);

}

function LibraryPage() {
  const library = useList("LibraryItem", { published: true }, { sort: "-created_date", realtime: true });
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");

  const categories = ["All", ...Array.from(new Set(library.items.map((i) => i.category).filter(Boolean)))];
  const filtered = library.items.filter((item) => {
    const inCategory = category === "All" || item.category === category;
    const q = query.trim().toLowerCase();
    const matches =
    !q || `${item.title} ${item.author || ""} ${item.category || ""}`.toLowerCase().includes(q);
    return inCategory && matches;
  });

  return (
    <div>
      <PageTitle eyebrow="Members portal" title="Library" subtitle="Books, commentaries and more" />

      <div className="mb-4 flex items-center gap-2.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
        <Search className="h-4 w-4 text-mu" aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search the library"
          aria-label="Search the library"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-cream outline-none placeholder:text-mu" />
        
      </div>

      <div className="no-scrollbar -mx-[18px] mb-4 flex gap-2 overflow-x-auto px-[18px] md:mx-0 md:px-0">
        {categories.map((c) =>
        <button
          key={c}
          type="button"
          data-on={category === c}
          onClick={() => setCategory(c)}
          className="chip"
          aria-pressed={category === c}>
          
            {c}
          </button>
        )}
      </div>

      {library.loading ?
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) =>
        <div key={i} className="h-[220px] animate-pulse rounded-[22px] bg-[rgba(25,21,16,0.05)]" />
        )}
        </div> :
      library.error ?
      <EmptyState
        icon={BookOpen}
        title="The library didn’t load"
        hint={library.error}
        action={
        <button type="button" className="pill-btn mt-2" onClick={library.reload}>
              Try again
            </button>
        } /> :

      filtered.length === 0 ?
      <EmptyState
        icon={BookOpen}
        title={library.items.length ? "Nothing in this category yet" : "Nothing published yet"}
        hint={
        library.items.length ?
        "Try another category or clear your search." :
        "The church office publishes books here — they’ll appear as soon as they’re live."
        } /> :


      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {filtered.map((item) =>
        <Link
          key={item.id}
          to="/library/$itemId"
          params={{ itemId: item.id }}
          className="glass group overflow-hidden p-3 no-underline transition-colors hover:border-gold">
          
              <div className="mb-3 h-[132px] w-full overflow-hidden rounded-[14px]">
                <Cover item={item} />
              </div>
              <p className="line-clamp-2 text-[12.5px] font-semibold text-[hsl(var(--foreground))]">{item.title}</p>
              <p className="mt-0.5 truncate text-[11px] text-mu">{item.author || item.category}</p>
              <span className="tag mt-2 inline-block">{item.category || "Book"}</span>
            </Link>
        )}
        </div>
      }
    </div>);

}