export function DeimosLogo({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" className={className}>
      <defs>
        <linearGradient id="dm-bg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#171e2e" />
          <stop offset="100%" stopColor="#0b0e14" />
        </linearGradient>
        <linearGradient id="dm-moon" x1="18" y1="14" x2="46" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e2e8f0" />
          <stop offset="45%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#1e1b4b" />
        </linearGradient>
        <linearGradient id="dm-orbit" x1="6" y1="42" x2="58" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6366f1" stopOpacity="0.25" />
          <stop offset="50%" stopColor="#6366f1" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
        <clipPath id="dm-moon-clip">
          <circle cx="32" cy="32" r="16" />
        </clipPath>
      </defs>

      <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#dm-bg)" stroke="#232c40" strokeWidth="2" />
      <path
        d="M 10 40 C 12 24, 52 12, 54 24"
        stroke="#6366f1"
        strokeOpacity="0.35"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="32" cy="32" r="16" fill="url(#dm-moon)" />
      <g clipPath="url(#dm-moon-clip)">
        <circle cx="40" cy="35" r="15" fill="#0b0e14" fillOpacity="0.72" />
        <circle cx="24.5" cy="24.5" r="2.2" fill="#312e81" fillOpacity="0.35" />
        <circle cx="20.5" cy="33" r="1.5" fill="#312e81" fillOpacity="0.3" />
        <circle cx="28" cy="20" r="1.1" fill="#312e81" fillOpacity="0.25" />
      </g>
      <path
        d="M 54 24 C 56 36, 16 52, 10 40"
        stroke="url(#dm-orbit)"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <circle cx="49" cy="31.5" r="3.4" fill="#38bdf8" />
      <circle cx="49" cy="31.5" r="1.4" fill="#ffffff" />
    </svg>
  );
}
