import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, ShieldCheck, UserRound } from "lucide-react";
import { Backdrop } from "@/components/brand/Backdrop";
import Logo from "@/components/brand/Logo";

function PortalCard({ icon: Icon, title, copy, to = "/login", returnTo }) {
  return (
    <Link
      to={to}
      search={returnTo ? { returnTo } : {}}
      className="group block rounded-[16px] border border-white/10 bg-[linear-gradient(150deg,#211c14,#0a0a0a_72%)] p-6 text-[#f5f1e7] no-underline shadow-[0_30px_60px_-46px_rgba(20,17,12,0.9)] transition-all hover:border-[rgba(201,167,107,0.5)]"
    >
      <div className="flex items-center gap-4">
        <span className="flex h-12 w-12 flex-none items-center justify-center rounded-full border border-[rgba(201,167,107,0.35)] bg-[rgba(201,167,107,0.1)] text-[#ff8a3d]">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="font-serifd text-[23px] font-normal leading-tight tracking-[-0.02em]">{title}</div>
          <div className="mt-1 text-[11.5px] text-[#b3b3b3]">{copy}</div>
        </div>
        <ChevronRight
          className="ml-auto h-5 w-5 text-[#8a8a8a] transition-transform group-hover:translate-x-1 group-hover:text-[#ff8a3d]"
          aria-hidden="true"
        />
      </div>
    </Link>
  );
}

export function PortalPage() {
  return (
    <main className="relative min-h-[100dvh] w-full overflow-hidden">
      <Backdrop />
      <div className="relative z-10 mx-auto flex min-h-[100dvh] w-full max-w-6xl flex-col px-6 pb-10 pt-[max(24px,env(safe-area-inset-top))] lg:grid lg:grid-cols-2 lg:items-center lg:gap-16 lg:px-10">
        <div className="lg:py-16">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <Link to="/" aria-label="Back to welcome" className="icon-btn no-underline">
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </Link>
            <Logo size={40} withWordmark={false} />
          </div>
          <div className="mb-8 hidden lg:block">
            <Logo size={76} />
          </div>
          <h1 className="gold-title h-display text-[36px] lg:text-[52px]">Welcome home</h1>
          <p className="mt-2 text-[12.5px] text-mu lg:text-[14px]">Choose how you want to enter.</p>
          <p className="mt-8 hidden max-w-sm text-[12px] leading-relaxed text-mu lg:block">
            Members read and listen to the Word, keep notes, follow the calendar and give. The
            church office manages members, library, media, events and finance — everything
            published appears in the member app straight away.
          </p>
        </div>

        <div className="mt-auto space-y-3.5 lg:mt-0">
          <PortalCard
            icon={UserRound}
            title="Members portal"
            copy="Bible, sermons, notes, events and giving"
            returnTo="/home"
          />
          <PortalCard
            icon={ShieldCheck}
            title="Admin portal"
            copy="Password required — members, library, media, calendar and finance"
            to="/admin"
          />
          <p className="pt-2 text-center text-[11px] text-mu">
            Rise-Up Bible Church · Psalm 119:105
          </p>
        </div>
      </div>
    </main>
  );
}

export default PortalPage;