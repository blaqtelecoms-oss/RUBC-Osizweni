import { ArrowUpRight } from "lucide-react";
import { Image } from "@/components/ui/image";

const SANCTUARY =
  "https://media.base44.com/images/public/6af457b18b97f5ec0e39c834/2336897f5_generated_image.png";

// "Verse of the day" — an espresso panel with a hushed sanctuary photograph behind the words.
export default function VerseHero({ verse, onOpen }) {
  return (
    <div className="espresso-card mt-1 px-6 pb-6 pt-6">
      <Image
        src={SANCTUARY}
        alt=""
        fittingType="fill"
        className="absolute inset-0 h-full w-full opacity-[0.22]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(120deg,rgba(20,17,12,0.94),rgba(20,17,12,0.62))]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[7px] rounded-[13px] border border-[#ff6600]/15"
      />
      <div className="relative">
        <span className="inline-flex items-center gap-2.5 text-[9px] font-semibold uppercase tracking-[0.3em] text-[#ff8a3d]">
          <span className="h-px w-6 bg-[#ff6600]/70" aria-hidden="true" />
          Verse of the day
        </span>
        <p className="mb-6 mt-5 font-serifd text-[22px] font-light leading-[1.36] tracking-[-0.022em] text-[#f7f2e6] sm:text-[25px]">
          “{verse.text}”
        </p>
        <div className="flex items-center gap-3 border-t border-white/12 pt-4">
          <span className="flex-1 text-[9.5px] font-semibold uppercase tracking-[0.24em] text-[#c9c9c9]">
            {verse.reference}
          </span>
          <button
            type="button"
            onClick={onOpen}
            aria-label={`Read ${verse.reference} in the Bible`}
            className="flex h-9 items-center gap-2 rounded-full border border-[#ff6600]/45 px-4 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-[#e8d5ac] transition-colors hover:bg-[#ff6600]/15"
          >
            Read
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}