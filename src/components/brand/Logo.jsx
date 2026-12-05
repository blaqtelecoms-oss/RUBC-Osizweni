import { useId } from "react";

// Rise-Up Bible Church mark: a bold orange "R" with the harvest dot.
export function LogoMark({ size = 56, className = "" }) {
  const gid = useId().replace(/:/g, "");
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      role="img"
      aria-label="Rise-Up Bible Church"
    >
      <defs>
        <linearGradient id={`ru-${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff8a3d" />
          <stop offset="0.5" stopColor="#ff6600" />
          <stop offset="1" stopColor="#e65100" />
        </linearGradient>
      </defs>
      <path
        d="M24 86V26h29c15 0 23 8 23 19s-8 19-23 19H24"
        fill="none"
        stroke={`url(#ru-${gid})`}
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M50 64l25 22"
        fill="none"
        stroke={`url(#ru-${gid})`}
        strokeWidth="13"
        strokeLinecap="round"
      />
      <circle cx="85" cy="84" r="9" fill="currentColor" />
    </svg>
  );
}

// The striped E from the wordmark.
function StripeE() {
  return (
    <svg
      viewBox="0 0 10 12"
      aria-hidden="true"
      className="inline-block h-[0.7em] w-[0.58em] align-[-0.02em]"
      fill="currentColor"
    >
      <rect y="0.6" width="9.4" height="2.4" rx="0.7" />
      <rect y="4.8" width="9.4" height="2.4" rx="0.7" />
      <rect y="9" width="9.4" height="2.4" rx="0.7" />
    </svg>
  );
}

export function Wordmark({ className = "" }) {
  return (
    <span className={`inline-flex flex-col gap-[3px] leading-none ${className}`}>
      <span className="flex items-center gap-[0.08em] font-body text-[13px] font-bold uppercase leading-none tracking-[0.13em] text-current">
        RIS
        <StripeE />
        -UP
      </span>
      <span className="font-body text-[7.5px] font-semibold uppercase leading-none tracking-[0.34em] text-current opacity-75">
        Bible Church
      </span>
    </span>
  );
}

export default function Logo({ size = 56, withWordmark = true, className = "" }) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <LogoMark size={size} />
      {withWordmark ? <Wordmark /> : null}
    </div>
  );
}
