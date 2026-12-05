import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, Download, FileText } from "lucide-react";
import EmptyState from "@/components/shell/EmptyState";
import { base44 } from "@/api/base44Client";
import { fmtDate } from "@/lib/format";

export const Route = createFileRoute("/_authed/library/$itemId")({
  component: LibraryReader,
});

function LibraryReader() {
  const { itemId } = Route.useParams();
  const [item, setItem] = useState(null);
  const [state, setState] = useState("loading");

  useEffect(() => {
    let alive = true;
    base44.entities.LibraryItem.get(itemId)
      .then((record) => {
        if (alive) {
          setItem(record);
          setState("ready");
        }
      })
      .catch((error) => {
        if (alive) setState(error?.status === 404 ? "missing" : "error");
      });
    return () => {
      alive = false;
    };
  }, [itemId]);

  if (state === "loading") {
    return <div className="glass h-[320px] animate-pulse" aria-label="Loading book" />;
  }

  if (state !== "ready") {
    return (
      <EmptyState
        icon={BookOpen}
        title={state === "missing" ? "This book isn’t available" : "We couldn’t open this book"}
        hint={
          state === "missing"
            ? "It may have been unpublished or removed by the church office."
            : "Check your connection and try again."
        }
        action={
          <Link to="/library" className="pill-btn mt-2">
            Back to the library
          </Link>
        }
      />
    );
  }

  const isPdf = item.file_url && /\.pdf($|\?)/i.test(item.file_url);

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <Link to="/library" className="icon-btn no-underline" aria-label="Back to the library">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[10px] uppercase tracking-[0.18em] text-mu">
            {item.category || "Library"}
          </p>
          <h1 className="gold-title h-display truncate text-[26px] leading-tight">{item.title}</h1>
          <p className="truncate text-[11.5px] text-mu">
            {item.author || "Rise-Up Bible Church"}
            {item.created_date ? ` · ${fmtDate(item.created_date)}` : ""}
          </p>
        </div>
      </div>

      <div className="ivory-page">
        <div className="mb-4 flex items-center justify-between">
          <span className="tag !bg-[rgba(168,112,29,0.12)] !text-[var(--ivory-accent)]">
            {item.category || "Book"}
          </span>
          {item.file_url ? (
            <a
              href={item.file_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-full border border-[rgba(143,91,23,0.28)] px-4 py-2 text-[11.5px] font-semibold text-[var(--ivory-accent)] no-underline"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download
            </a>
          ) : null}
        </div>
        {isPdf ? (
          <iframe
            title={`${item.title} reader`}
            src={item.file_url}
            className="h-[70vh] w-full rounded-[16px] border border-[rgba(143,91,23,0.18)]"
          />
        ) : (
          <>
            <p className="font-serifd text-[18px] leading-[1.75] text-cocoa">
              {item.description || "No description was added for this title."}
            </p>
            {item.file_url ? (
              <a
                href={item.file_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#15100b] px-5 py-3 text-[12px] font-semibold text-[#f6eddf] no-underline"
              >
                <FileText className="h-4 w-4" aria-hidden="true" /> Open the file
              </a>
            ) : (
              <p className="mt-6 rounded-[14px] border border-dashed border-[rgba(143,91,23,0.28)] px-4 py-3 text-[12px] text-[#7d6c56]">
                No file has been attached to this title yet — the church office can upload the PDF,
                EPUB or DOCX in the Library admin.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}