import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  CalendarDays,
  Heart,
  PlayCircle,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import IndexRow from "@/components/shell/IndexRow";
import { useAuth } from "@/lib/AuthContext";
import { displayName, useMemberProfile } from "@/lib/memberProfile";
import { fmtDate, initials } from "@/lib/format";

export const Route = createFileRoute("/_authed/more")({
  head: () => ({ meta: [{ title: "More — Rise-Up Bible Church" }] }),
  component: MorePage,
});

const GROUPS = [
  {
    label: "Church life",
    links: [
      {
        to: "/events",
        label: "Events",
        copy: "Weekly gatherings and what’s coming",
        icon: CalendarDays,
      },
      { to: "/watch", label: "Watch", copy: "Sermons and services", icon: PlayCircle },
    ],
  },
  {
    label: "Your account",
    links: [
      {
        to: "/give",
        label: "Give",
        copy: "Tithe, offering, building and missions",
        icon: Heart,
      },
      {
        to: "/profile",
        label: "Profile and settings",
        copy: "Your account and preferences",
        icon: UserRound,
      },
    ],
  },
];

function MorePage() {
  const { user } = useAuth();
  const { profile } = useMemberProfile();
  const name = displayName(profile, user);

  let counted = 0;

  return (
    <div>
      <div className="member-card">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[8.5px] font-semibold uppercase tracking-[0.3em] text-[#ff6600]">
              Members portal
            </p>
            <p className="mt-2.5 truncate font-serifd text-[23px] leading-[1.12] text-[#f7f3e9]">
              {name}
            </p>
            <p className="mt-1.5 truncate text-[11px] text-[#a3a3a3]">{user?.email}</p>
          </div>
          <span className="seal" aria-hidden="true">
            {initials(name)}
          </span>
        </div>

        <div className="my-4 h-px bg-white/10" />

        <div className="flex items-center justify-between gap-3 text-[8.5px] font-semibold uppercase tracking-[0.22em] text-[#8a8a8a]">
          <span>Rise-Up Bible Church</span>
          <span>{fmtDate(user?.created_date) || "Member"}</span>
        </div>
      </div>

      {GROUPS.map((group) => (
        <section key={group.label} className="mt-8">
          <div className="mb-1 flex items-baseline gap-3">
            <span className="text-[9px] font-semibold uppercase tracking-[0.28em] text-mu">
              {group.label}
            </span>
            <span className="h-px flex-1 bg-[var(--line)]" aria-hidden="true" />
          </div>

          <div className="rise-stagger">
            {group.links.map(({ to, label, copy, icon }) => {
              counted += 1;
              return (
                <IndexRow
                  key={to}
                  to={to}
                  index={counted}
                  icon={icon}
                  label={label}
                  copy={copy}
                />
              );
            })}
          </div>
        </section>
      ))}

      {user?.role === "admin" ? (
        <Link
          to="/admin"
          className="group mt-8 flex items-center gap-3.5 rounded-[16px] border border-[rgba(138,106,52,0.3)] bg-[rgba(138,106,52,0.06)] p-4 no-underline transition-colors hover:border-[var(--brand)]"
        >
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full border border-[rgba(138,106,52,0.3)] text-[var(--brand)]">
            <ShieldCheck className="h-[17px] w-[17px]" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[8.5px] font-semibold uppercase tracking-[0.26em] text-[var(--brand)]">
              Church office
            </span>
            <span className="mt-1 block truncate font-serifd text-[15px] leading-tight text-ink">
              Admin portal
            </span>
          </span>
          <ArrowUpRight
            className="h-4 w-4 flex-none text-[var(--brand)] opacity-60 transition-opacity group-hover:opacity-100"
            aria-hidden="true"
          />
        </Link>
      ) : null}
    </div>
  );
}