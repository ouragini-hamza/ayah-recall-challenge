import { cn } from "@/lib/utils";

/** Eight-point star (khatam) used as a refined geometric brand mark and ornament. */
export function StarMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn("size-8", className)}>
      <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
        <rect x="11" y="11" width="26" height="26" rx="1" />
        <rect x="11" y="11" width="26" height="26" rx="1" transform="rotate(45 24 24)" />
        <circle cx="24" cy="24" r="6" />
        <circle cx="24" cy="24" r="1.8" fill="currentColor" />
      </g>
    </svg>
  );
}
