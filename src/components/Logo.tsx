/** Wavefunction mark: a standing wave inside a circle. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden fill="none">
      <circle cx="16" cy="16" r="14.5" stroke="var(--line)" strokeWidth="1.5" />
      <path
        d="M4.5 16 C 7 6.5, 10 6.5, 12.25 16 S 17.5 25.5, 20 16 S 25.25 6.5, 27.5 16"
        stroke="var(--signal)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="12.25" cy="16" r="1.9" fill="var(--ink)" />
    </svg>
  );
}
