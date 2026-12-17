export type ActiveAgency = 'pd' | 'sheriff' | 'fire' | 'ems' | 'civilian';

export interface AgencyMeta {
  id: ActiveAgency;
  code: string;
  roleTag: string;
  headerTitle: string;
  shortLabel: string;
  fullName: string;
  channel: string;
  accentClass: string;
}

export const AGENCY_META: Record<ActiveAgency, AgencyMeta> = {
  pd: {
    id: 'pd',
    code: 'LCPD',
    roleTag: 'POLICE MDT',
    headerTitle: 'POLICE MDT',
    shortLabel: 'PD',
    fullName: 'Liberty County Police Dept.',
    channel: 'CH 1',
    accentClass: 'lc-agency-pd',
  },
  sheriff: {
    id: 'sheriff',
    code: 'LCSO',
    roleTag: 'SHERIFF MDT',
    headerTitle: 'SHERIFF MDT',
    shortLabel: 'SHERIFF',
    fullName: 'Liberty County Sheriff Office',
    channel: 'CH 2',
    accentClass: 'lc-agency-sheriff',
  },
  fire: {
    id: 'fire',
    code: 'LCFD',
    roleTag: 'FIRE DISPATCH',
    headerTitle: 'FIRE DISPATCH',
    shortLabel: 'FIRE',
    fullName: 'Liberty County Fire Dept.',
    channel: 'TAC 1',
    accentClass: 'lc-agency-fire',
  },
  ems: {
    id: 'ems',
    code: 'LCEMS',
    roleTag: 'EMS DISPATCH',
    headerTitle: 'EMS DISPATCH',
    shortLabel: 'EMS',
    fullName: 'Liberty County EMS',
    channel: 'MED 1',
    accentClass: 'lc-agency-ems',
  },
  civilian: {
    id: 'civilian',
    code: 'MDT',
    roleTag: 'RESPONDER LOGIN',
    headerTitle: 'MDT ACCESS',
    shortLabel: 'CIV',
    fullName: 'Liberty Connect Responder Terminal',
    channel: 'CH —',
    accentClass: 'lc-agency-civilian',
  },
};

export function DeptIcon({ agency, size = 28 }: { agency: ActiveAgency; size?: number }) {
  if (agency === 'pd') {
    // Glowing electric-blue Police Badge / Patrol Lightbar emblem (LCPD)
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className="lc-dept-svg lc-dept-svg-pd"
      >
        <defs>
          <radialGradient id="lc-pd-glow" cx="50%" cy="45%" r="50%">
            <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="lc-pd-shield" x1="6" y1="5" x2="30" y2="31" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="55%" stopColor="#2563eb" />
            <stop offset="100%" stopColor="#1e3a8a" />
          </linearGradient>
        </defs>
        <circle cx="18" cy="18" r="17" fill="url(#lc-pd-glow)" />
        {/* Lightbar rays */}
        <path
          d="M18 3.2V5.8M11.2 5.2L12.8 7.3M24.8 5.2L23.2 7.3M6.8 9.6L9.4 10.6M29.2 9.6L26.6 10.6"
          stroke="#7dd3fc"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        {/* Patrol badge shield */}
        <path
          d="M18 7.5L27.5 10.6V17.4C27.5 23.6 23.4 28.4 18 30.8C12.6 28.4 8.5 23.6 8.5 17.4V10.6L18 7.5Z"
          fill="url(#lc-pd-shield)"
          stroke="#93c5fd"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Lightbar dome */}
        <rect x="12.2" y="13.5" width="11.6" height="4.4" rx="2.2" fill="#0b1526" stroke="#bae6fd" strokeWidth="1.1" />
        <rect x="13.4" y="14.6" width="4.1" height="2.2" rx="1" fill="#38bdf8" />
        <rect x="18.5" y="14.6" width="4.1" height="2.2" rx="1" fill="#ef4444" />
        {/* Star accent */}
        <path
          d="M18 20.2L19.1 22.5L21.6 22.8L19.8 24.5L20.2 27L18 25.8L15.8 27L16.2 24.5L14.4 22.8L16.9 22.5L18 20.2Z"
          fill="#e0f2fe"
        />
      </svg>
    );
  }

  if (agency === 'sheriff') {
    // Glowing gold/blue 6-point Sheriff Star emblem (LCSO)
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className="lc-dept-svg lc-dept-svg-sheriff"
      >
        <defs>
          <radialGradient id="lc-sh-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#b45309" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="lc-sh-gold" x1="7" y1="6" x2="29" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
        </defs>
        <circle cx="18" cy="18" r="17" fill="url(#lc-sh-glow)" />
        {/* 6-point star */}
        <polygon
          points="18,4.2 21.4,11.8 29.8,11.2 24.8,18 29.8,24.8 21.4,24.2 18,31.8 14.6,24.2 6.2,24.8 11.2,18 6.2,11.2 14.6,11.8"
          fill="url(#lc-sh-gold)"
          stroke="#fef3c7"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        {/* Star tips */}
        <circle cx="18" cy="4.2" r="1.4" fill="#fef3c7" />
        <circle cx="29.8" cy="11.2" r="1.4" fill="#fef3c7" />
        <circle cx="29.8" cy="24.8" r="1.4" fill="#fef3c7" />
        <circle cx="18" cy="31.8" r="1.4" fill="#fef3c7" />
        <circle cx="6.2" cy="24.8" r="1.4" fill="#fef3c7" />
        <circle cx="6.2" cy="11.2" r="1.4" fill="#fef3c7" />
        {/* Inner blue seal */}
        <circle cx="18" cy="18" r="5.6" fill="#0f2547" stroke="#fde68a" strokeWidth="1.3" />
        <circle cx="18" cy="18" r="2.2" fill="#fbbf24" />
      </svg>
    );
  }

  if (agency === 'fire') {
    // Glowing crimson/amber Fire Maltese Cross & Flame emblem (LCFD)
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className="lc-dept-svg lc-dept-svg-fire"
      >
        <defs>
          <radialGradient id="lc-fire-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ef4444" stopOpacity="0.52" />
            <stop offset="100%" stopColor="#991b1b" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="lc-fire-cross" x1="6" y1="6" x2="30" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#f87171" />
            <stop offset="55%" stopColor="#dc2626" />
            <stop offset="100%" stopColor="#7f1d1d" />
          </linearGradient>
        </defs>
        <circle cx="18" cy="18" r="17" fill="url(#lc-fire-glow)" />
        {/* Maltese Cross arms */}
        <path
          d="M18 14L13 5.2L18 7.6L23 5.2L18 14ZM22 18L30.8 13L28.4 18L30.8 23L22 18ZM18 22L23 30.8L18 28.4L13 30.8L18 22ZM14 18L5.2 23L7.6 18L5.2 13L14 18Z"
          fill="url(#lc-fire-cross)"
          stroke="#fca5a5"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        {/* Center emblem + flame */}
        <circle cx="18" cy="18" r="6.2" fill="#1c0d10" stroke="#fbbf24" strokeWidth="1.4" />
        <path
          d="M18 13.4C19.8 15.6 21.1 17 21.1 18.9C21.1 20.6 19.7 22 18 22C16.3 22 14.9 20.6 14.9 18.9C14.9 17.7 15.6 16.7 16.4 15.8C16.5 16.9 17.1 17.3 17.5 17.2C17.2 15.8 17.4 14.4 18 13.4Z"
          fill="#f59e0b"
        />
        <path
          d="M18 17.2C18.9 18.2 19.4 18.9 19.4 19.8C19.4 20.6 18.8 21.2 18 21.2C17.2 21.2 16.6 20.6 16.6 19.8C16.6 19 17.2 18.2 18 17.2Z"
          fill="#fef08a"
        />
      </svg>
    );
  }

  if (agency === 'ems') {
    // Glowing red/cyan Medical Star of Life emblem (LCEMS)
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className="lc-dept-svg lc-dept-svg-ems"
      >
        <defs>
          <radialGradient id="lc-ems-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#0e7490" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="18" cy="18" r="17" fill="url(#lc-ems-glow)" />
        {/* 6-bar Star of Life */}
        <g stroke="#bae6fd" strokeWidth="0.9">
          <rect x="15.3" y="4.5" width="5.4" height="27" rx="1.2" fill="#06b6d4" />
          <rect
            x="15.3"
            y="4.5"
            width="5.4"
            height="27"
            rx="1.2"
            fill="#0284c7"
            transform="rotate(60 18 18)"
          />
          <rect
            x="15.3"
            y="4.5"
            width="5.4"
            height="27"
            rx="1.2"
            fill="#0284c7"
            transform="rotate(120 18 18)"
          />
        </g>
        {/* Red medical cross / rod of Asclepius core */}
        <circle cx="18" cy="18" r="5.8" fill="#0a1628" stroke="#67e8f9" strokeWidth="1.2" />
        <path
          d="M16.7 13.6H19.3V16.7H22.4V19.3H19.3V22.4H16.7V19.3H13.6V16.7H16.7V13.6Z"
          fill="#ef4444"
          stroke="#fecaca"
          strokeWidth="0.6"
        />
      </svg>
    );
  }

  // Neutral shield for restricted / civilian view
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="lc-dept-svg lc-dept-svg-civilian"
    >
      <path
        d="M18 5.5L28 9.2V17.4C28 24 23.6 28.9 18 31.2C12.4 28.9 8 24 8 17.4V9.2L18 5.5Z"
        fill="#1e293b"
        stroke="#94a3b8"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M14 14L22 22M22 14L14 22" stroke="#f87171" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export type MdtGlyphName =
  | 'utilities'
  | 'messages'
  | 'person'
  | 'vehicle'
  | 'bolo'
  | 'reports'
  | 'dispatch'
  | 'callLog'
  | 'callHistory'
  | 'unitStatus'
  | 'mapping'
  | 'refresh'
  | 'search'
  | 'assigned'
  | 'clear'
  | 'emergency'
  | 'worklist'
  | 'flag';

export function MdtGlyph({ name, size = 18 }: { name: MdtGlyphName; size?: number }) {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };

  switch (name) {
    case 'utilities':
      return (
        <svg {...props}>
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
        </svg>
      );
    case 'messages':
      return (
        <svg {...props}>
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />
          <path d="M8 9h8M8 13h5" />
        </svg>
      );
    case 'person':
      return (
        <svg {...props}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6" />
        </svg>
      );
    case 'vehicle':
      return (
        <svg {...props}>
          <path d="M5 17H3v-5l2-5h14l2 5v5h-2" />
          <circle cx="7.5" cy="17.5" r="2" />
          <circle cx="16.5" cy="17.5" r="2" />
          <path d="M9.5 17.5h5M5 12h14" />
        </svg>
      );
    case 'bolo':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
        </svg>
      );
    case 'reports':
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6M8 13h8M8 17h6" />
        </svg>
      );
    case 'dispatch':
      return (
        <svg {...props}>
          <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
          <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
          <circle cx="12" cy="12" r="2" />
          <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
          <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
        </svg>
      );
    case 'callLog':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <path d="M8 9h8M8 13h8M8 17h5" />
        </svg>
      );
    case 'callHistory':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3.5 2" />
        </svg>
      );
    case 'unitStatus':
      return (
        <svg {...props}>
          <path d="M4 17a8 8 0 1 1 16 0" />
          <path d="M12 17l3.5-5.5" />
          <circle cx="12" cy="17" r="1.5" />
        </svg>
      );
    case 'mapping':
      return (
        <svg {...props}>
          <path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20Z" />
          <path d="M9 4v13.5M15 6.5V20" />
        </svg>
      );
    case 'refresh':
      return (
        <svg {...props}>
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <path d="M21 3v6h-6" />
        </svg>
      );
    case 'search':
      return (
        <svg {...props}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case 'assigned':
      return (
        <svg {...props}>
          <path d="M12 3l7 4v5c0 4.5-3 8-7 9-4-1-7-4.5-7-9V7l7-4Z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case 'clear':
      return (
        <svg {...props}>
          <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
          <path d="M10 11v5M14 11v5" />
        </svg>
      );
    case 'emergency':
      return (
        <svg {...props}>
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
      );
    case 'worklist':
      return (
        <svg {...props}>
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <path d="M9 12h6M9 16h4" />
        </svg>
      );
    case 'flag':
      return (
        <svg {...props}>
          <path d="M4 21V4m0 0h12l-2 4.5 2 4.5H4" />
        </svg>
      );
  }
}
