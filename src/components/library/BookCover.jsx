import { BookOpen } from "lucide-react";

/**
 * A book cover with a styled fallback for editions Gutendex has no artwork for —
 * warm cream card, charcoal ink and the title set in the serif face.
 */
export default function BookCover({ src, title, className = "", imgClassName = "" }) {
  return (
    <div
      className={`relative overflow-hidden rounded-[10px] border border-[rgba(28,25,23,0.12)] bg-[#f3ece1] ${className}`}
    >
      {src ? (
        <img
          src={src}
          alt={`Cover of ${title}`}
          loading="lazy"
          className={`h-full w-full object-cover ${imgClassName}`}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[linear-gradient(150deg,#faf7f2,#e9dfd0)] px-2.5 py-3 text-center">
          <BookOpen className="h-4 w-4 flex-none text-[#a98b63]" aria-hidden="true" />
          <span className="line-clamp-4 font-serifd text-[10.5px] leading-[1.25] text-[#3a332b]">
            {title}
          </span>
        </div>
      )}
    </div>
  );
}
