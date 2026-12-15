export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg
      className="logo"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="miconta"
    >
      <rect width="64" height="64" rx="16" fill="var(--brand)" />
      <path
        d="M44 20.5A16 16 0 1 0 44 43.5"
        fill="none"
        stroke="var(--brand-ink)"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M26 25.5h12M23 32h15M26 38.5h12"
        fill="none"
        stroke="var(--brand-ink)"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  )
}
