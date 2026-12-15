export function Logo({
  size = 32,
  decorativo = false,
}: {
  size?: number
  decorativo?: boolean
}) {
  return (
    <svg
      className="logo"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      {...(decorativo
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': 'miconta' })}
    >
      <rect width="64" height="64" rx="16" fill="var(--brand)" />
      <path
        d="M39.5 22.4A15 15 0 1 0 39.5 41.6"
        fill="none"
        stroke="var(--brand-ink)"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <path
        d="M44 26h10M44 32h14M44 38h8"
        fill="none"
        stroke="var(--brand-ink)"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
    </svg>
  )
}
