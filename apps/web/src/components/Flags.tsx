export function CountryFlag({ nation, size = 22 }: { nation: string; size?: number }) {
  const h = Math.round(size * 0.7);
  const common = { width: size, height: h, viewBox: '0 0 30 21', className: 'flag-svg', role: 'img', 'aria-label': nation } as const;

  switch (nation) {
    case 'India':
      return (
        <svg {...common}>
          <rect width="30" height="7" fill="#FF9933" />
          <rect y="7" width="30" height="7" fill="#FFFFFF" />
          <rect y="14" width="30" height="7" fill="#138808" />
          <circle cx="15" cy="10.5" r="2.6" fill="none" stroke="#000080" strokeWidth="0.9" />
          <circle cx="15" cy="10.5" r="0.7" fill="#000080" />
        </svg>
      );
    case 'Australia':
      return (
        <svg {...common}>
          <rect width="30" height="21" fill="#012169" />
          <rect width="14" height="10" fill="#012169" />
          <path d="M0 0 L14 10 M14 0 L0 10" stroke="#fff" strokeWidth="2.2" />
          <path d="M0 0 L14 10 M14 0 L0 10" stroke="#C8102E" strokeWidth="1" />
          <path d="M7 0 V10 M0 5 H14" stroke="#fff" strokeWidth="3.2" />
          <path d="M7 0 V10 M0 5 H14" stroke="#C8102E" strokeWidth="1.8" />
          <circle cx="7" cy="15.5" r="2" fill="#fff" />
          <circle cx="23" cy="5" r="1.1" fill="#fff" />
          <circle cx="26" cy="9" r="1.1" fill="#fff" />
          <circle cx="21" cy="10" r="1.1" fill="#fff" />
          <circle cx="23.5" cy="15" r="1.1" fill="#fff" />
        </svg>
      );
    case 'England':
      return (
        <svg {...common}>
          <rect width="30" height="21" fill="#FFFFFF" />
          <path d="M15 0 V21 M0 10.5 H30" stroke="#CE1124" strokeWidth="4.5" />
        </svg>
      );
    case 'South Africa':
      return (
        <svg {...common}>
          <rect width="30" height="10.5" fill="#E03C31" />
          <rect y="10.5" width="30" height="10.5" fill="#001489" />
          <path d="M0 0 L14 10.5 L0 21 Z" fill="#000000" />
          <path d="M0 0 L14 10.5 L0 21 M14 10.5 H30" fill="none" stroke="#FFFFFF" strokeWidth="6" />
          <path d="M0 0 L14 10.5 L0 21 M14 10.5 H30" fill="none" stroke="#007749" strokeWidth="4" />
          <path d="M0 3 L10 10.5 L0 18" fill="none" stroke="#FFB81C" strokeWidth="1.6" />
        </svg>
      );
    case 'New Zealand':
      return (
        <svg {...common}>
          <rect width="30" height="21" fill="#00247D" />
          <path d="M0 0 L14 10 M14 0 L0 10" stroke="#fff" strokeWidth="2.2" />
          <path d="M0 0 L14 10 M14 0 L0 10" stroke="#CC142B" strokeWidth="1" />
          <path d="M7 0 V10 M0 5 H14" stroke="#fff" strokeWidth="3.2" />
          <path d="M7 0 V10 M0 5 H14" stroke="#CC142B" strokeWidth="1.8" />
          <circle cx="23" cy="5" r="1.4" fill="#CC142B" stroke="#fff" strokeWidth="0.6" />
          <circle cx="26" cy="9.5" r="1.3" fill="#CC142B" stroke="#fff" strokeWidth="0.6" />
          <circle cx="20.5" cy="10" r="1.3" fill="#CC142B" stroke="#fff" strokeWidth="0.6" />
          <circle cx="23" cy="16" r="1.5" fill="#CC142B" stroke="#fff" strokeWidth="0.6" />
        </svg>
      );
    case 'West Indies':
      return (
        <svg {...common}>
          <rect width="30" height="21" fill="#7B002C" />
          <circle cx="15" cy="10.5" r="5.5" fill="none" stroke="#F4C430" strokeWidth="1.5" />
          <path d="M15 6.5 L15 14 M12 10.5 H18" stroke="#F4C430" strokeWidth="1.5" />
        </svg>
      );
    case 'Sri Lanka':
      return (
        <svg {...common}>
          <rect width="30" height="21" fill="#FFBE29" />
          <rect x="2" y="2" width="4.5" height="17" fill="#00534E" />
          <rect x="6.5" y="2" width="4.5" height="17" fill="#EB7400" />
          <rect x="12.5" y="2" width="15.5" height="17" fill="#8D153A" />
          <circle cx="20.2" cy="10.5" r="3.5" fill="#FFBE29" />
        </svg>
      );
    case 'Afghanistan':
      return (
        <svg {...common}>
          <rect width="10" height="21" fill="#000000" />
          <rect x="10" width="10" height="21" fill="#D32011" />
          <rect x="20" width="10" height="21" fill="#007A36" />
          <circle cx="15" cy="10.5" r="2.8" fill="none" stroke="#FFFFFF" strokeWidth="1" />
        </svg>
      );
    case 'Bangladesh':
      return (
        <svg {...common}>
          <rect width="30" height="21" fill="#006A4E" />
          <circle cx="13.5" cy="10.5" r="5.5" fill="#F42A41" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <rect width="30" height="21" fill="#1e3a8a" />
          <circle cx="15" cy="10.5" r="6" fill="none" stroke="#93c5fd" strokeWidth="1.4" />
          <path d="M9 10.5 H21 M15 4.5 V16.5" stroke="#93c5fd" strokeWidth="1.2" />
        </svg>
      );
  }
}

export function OverseasBadge({ size = 16 }: { size?: number }) {
  return (
    <span className="os-badge" title="Overseas player">
      <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path d="M10.8 2.2a.9.9 0 0 0-1.6 0L7.5 7.4 2.4 9.5a.9.9 0 0 0 0 1.6l5.1 1.7-1.1 3.5a.8.8 0 0 0 1.2.9L10 15.6l2.4 1.6a.8.8 0 0 0 1.2-.9l-1.1-3.5 5.1-1.7a.9.9 0 0 0 0-1.6l-5.1-2.1-1.7-5.2Z" />
      </svg>
      <span>OS</span>
    </span>
  );
}
