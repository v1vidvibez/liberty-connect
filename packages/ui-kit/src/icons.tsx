import type { ReactNode } from 'react';

export type LcIconName =
  | 'messages'
  | 'calls'
  | 'emergency911'
  | 'camera'
  | 'photos'
  | 'maps'
  | 'contacts'
  | 'notes'
  | 'calendar'
  | 'reminders'
  | 'calculator'
  | 'wallet'
  | 'store'
  | 'settings'
  | 'connection'
  | 'notifications'
  | 'about'
  | 'backup'
  | 'folder'
  | 'mdt'
  | 'fireEms'
  | 'host'
  | 'lock'
  | 'unlock'
  | 'shield'
  | 'signal'
  | 'bell'
  | 'bellOff'
  | 'moon'
  | 'sun'
  | 'search'
  | 'plus'
  | 'trash'
  | 'restore'
  | 'star'
  | 'rotate'
  | 'crop'
  | 'download'
  | 'upload'
  | 'send'
  | 'paperclip'
  | 'pin'
  | 'recenter'
  | 'volume'
  | 'sparkles'
  | 'copy'
  | 'check'
  | 'close'
  | 'chevronLeft'
  | 'chevronRight'
  | 'edit'
  | 'alert'
  | 'wifi'
  | 'wifiOff';

export interface LcIconProps {
  name: LcIconName;
  size?: number;
  className?: string;
  label?: string;
}

function renderGlyph(name: LcIconName): ReactNode {
  switch (name) {
    case 'messages':
      return (
        <>
          <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16H10l-4.5 3.5V16A2.5 2.5 0 0 1 4 13.5z" />
          <path d="M8 9.5h8M8 12.5h5" />
        </>
      );
    case 'calls':
      return (
        <path d="M6.5 4.5h3l1.5 3.8-1.9 1.5a12 12 0 0 0 5.1 5.1l1.5-1.9 3.8 1.5v3a2 2 0 0 1-2.2 2A14.5 14.5 0 0 1 4.5 6.7 2 2 0 0 1 6.5 4.5z" />
      );
    case 'emergency911':
      return (
        <>
          <path d="M12 3l8 3.5v5.5c0 4.6-3.3 8.2-8 9.5-4.7-1.3-8-4.9-8-9.5V6.5z" />
          <path d="M12 8.5v5M9.5 11h5" />
        </>
      );
    case 'camera':
      return (
        <>
          <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H9l1.3-2h3.4L15 6h2.5A2.5 2.5 0 0 1 20 8.5v8.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17z" />
          <circle cx="12" cy="12.5" r="3.5" />
        </>
      );
    case 'photos':
      return (
        <>
          <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
          <circle cx="8.5" cy="9.5" r="1.5" />
          <path d="M4.5 17l5-4.5 3.5 3 2.5-2 4 3.5" />
        </>
      );
    case 'maps':
      return (
        <>
          <path d="M3.5 6.5L9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5L3.5 20z" />
          <path d="M9 4v13.5M15 6.5V20" />
        </>
      );
    case 'contacts':
      return (
        <>
          <rect x="4" y="3.5" width="16" height="17" rx="2.5" />
          <circle cx="12" cy="9.5" r="2.5" />
          <path d="M7.5 17a4.5 4.5 0 0 1 9 0" />
        </>
      );
    case 'notes':
      return (
        <>
          <path d="M5 4.5h14v11.5L15 20H5z" />
          <path d="M15 16v4M8.5 9h7M8.5 12.5h7" />
        </>
      );
    case 'calendar':
      return (
        <>
          <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
          <path d="M3.5 9.5h17M8 3.5v3M16 3.5v3" />
          <rect x="8" y="12.5" width="3.5" height="3" rx="0.6" />
        </>
      );
    case 'reminders':
      return (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M8.5 12.3l2.4 2.4 4.8-5" />
        </>
      );
    case 'calculator':
      return (
        <>
          <rect x="5" y="3.5" width="14" height="17" rx="2.5" />
          <rect x="8" y="6.5" width="8" height="3" rx="0.8" />
          <path d="M8.5 13h1M12 13h1M15.5 13h1M8.5 16.5h1M12 16.5h1M15.5 16.5h1" />
        </>
      );
    case 'wallet':
      return (
        <>
          <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
          <path d="M15 10h5.5v4H15a2 2 0 0 1 0-4z" />
        </>
      );
    case 'store':
      return (
        <>
          <path d="M4.5 9h15l-1 10.5H5.5z" />
          <path d="M8.5 9V7a3.5 3.5 0 0 1 7 0v2" />
          <path d="M12 12v4.5M9.75 14.25h4.5" />
        </>
      );
    case 'settings':
      return (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M5.9 5.9l1.4 1.4M16.7 16.7l1.4 1.4M18.1 5.9l-1.4 1.4M7.3 16.7l-1.4 1.4" />
        </>
      );
    case 'connection':
      return (
        <>
          <circle cx="6.5" cy="12" r="2.5" />
          <circle cx="17.5" cy="6.5" r="2.5" />
          <circle cx="17.5" cy="17.5" r="2.5" />
          <path d="M8.8 10.9l6.4-3.3M8.8 13.1l6.4 3.3" />
        </>
      );
    case 'notifications':
    case 'bell':
      return (
        <>
          <path d="M6.5 16h11l-1.3-2.5V10a4.2 4.2 0 1 0-8.4 0v3.5z" />
          <path d="M10 18.5a2.2 2.2 0 0 0 4 0" />
        </>
      );
    case 'bellOff':
      return (
        <>
          <path d="M6.5 16h11l-1.3-2.5V10a4.2 4.2 0 0 0-7.2-2.9" />
          <path d="M4 4l16 16" />
        </>
      );
    case 'about':
      return (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 11v5M12 8h.01" />
        </>
      );
    case 'backup':
      return (
        <>
          <path d="M7 16.5a4 4 0 0 1-.4-7.9A5.2 5.2 0 0 1 16.8 9a3.5 3.5 0 0 1 .7 6.9" />
          <path d="M12 12v7M9.5 14.5L12 12l2.5 2.5" />
        </>
      );
    case 'folder':
      return <path d="M3.5 6.5h6l2 2h9v9.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />;
    case 'mdt':
      return (
        <>
          <rect x="3.5" y="4.5" width="17" height="12.5" rx="2" />
          <path d="M8 20h8M12 17v3M7 9h6M7 12h10" />
        </>
      );
    case 'fireEms':
      return (
        <>
          <path d="M12 3.5c3.5 3.2 5.5 6.3 5.5 9.3a5.5 5.5 0 1 1-11 0c0-2 1-4.1 2.7-6.1.3 1.4 1.2 2.2 2.3 2.5-.6-2.1-.3-3.9.5-5.7z" />
        </>
      );
    case 'host':
      return (
        <>
          <rect x="4" y="4" width="16" height="6.5" rx="1.5" />
          <rect x="4" y="13.5" width="16" height="6.5" rx="1.5" />
          <path d="M7.5 7.25h.01M7.5 16.75h.01M11 7.25h5M11 16.75h5" />
        </>
      );
    case 'lock':
      return (
        <>
          <rect x="5" y="10.5" width="14" height="9.5" rx="2.2" />
          <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
        </>
      );
    case 'unlock':
      return (
        <>
          <rect x="5" y="10.5" width="14" height="9.5" rx="2.2" />
          <path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.6-1.6" />
        </>
      );
    case 'shield':
      return <path d="M12 3.5l7.5 3.2v5.1c0 4.4-3.1 8-7.5 9.2-4.4-1.2-7.5-4.8-7.5-9.2V6.7z" />;
    case 'signal':
      return <path d="M4.5 18.5v-3M9.5 18.5v-6M14.5 18.5v-9M19.5 18.5v-12" />;
    case 'moon':
      return <path d="M18.5 14.8A7 7 0 0 1 9.2 5.5a7.2 7.2 0 1 0 9.3 9.3z" />;
    case 'sun':
      return (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" />
        </>
      );
    case 'search':
      return (
        <>
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4 4" />
        </>
      );
    case 'plus':
      return <path d="M12 5v14M5 12h14" />;
    case 'trash':
      return (
        <>
          <path d="M4.5 6.5h15M9 6.5V4.5h6v2M7 6.5l1 13h8l1-13" />
        </>
      );
    case 'restore':
      return (
        <>
          <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 8.8" />
          <path d="M4.5 4.5v4.3h4.3" />
        </>
      );
    case 'star':
      return <path d="M12 3.8l2.5 5.1 5.6.8-4 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4-4 5.6-.8z" />;
    case 'rotate':
      return (
        <>
          <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3l2.2 2.1" />
          <path d="M19.5 4.5v4.3h-4.3" />
        </>
      );
    case 'crop':
      return <path d="M7 3.5v13.5h13.5M3.5 7H17v13.5" />;
    case 'download':
      return (
        <>
          <path d="M12 4.5v10.5M8 11.5l4 4 4-4M5 19h14" />
        </>
      );
    case 'upload':
      return (
        <>
          <path d="M12 15.5V5M8 8.5l4-4 4 4M5 19h14" />
        </>
      );
    case 'send':
      return <path d="M4 11.5l16-7-4.5 15.5-3.8-5.2z" />;
    case 'paperclip':
      return <path d="M16.5 7.5l-7.2 7.2a2.5 2.5 0 0 1-3.5-3.5l8-8a4 4 0 0 1 5.7 5.7l-8.2 8.2a5.5 5.5 0 0 1-7.8-7.8l7.2-7.2" />;
    case 'pin':
      return (
        <>
          <path d="M12 20.5s6-5.6 6-10a6 6 0 1 0-12 0c0 4.4 6 10 6 10z" />
          <circle cx="12" cy="10.5" r="2.1" />
        </>
      );
    case 'recenter':
      return (
        <>
          <circle cx="12" cy="12" r="5" />
          <path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3" />
        </>
      );
    case 'volume':
      return (
        <>
          <path d="M4.5 9.5H8l4.5-3.5v12L8 14.5H4.5z" />
          <path d="M16 9a4.5 4.5 0 0 1 0 6M18.5 6.8a7.5 7.5 0 0 1 0 10.4" />
        </>
      );
    case 'sparkles':
      return (
        <>
          <path d="M12 3.5l1.6 4.4 4.4 1.6-4.4 1.6L12 15.5l-1.6-4.4L6 9.5l4.4-1.6z" />
          <path d="M18.5 15l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
        </>
      );
    case 'copy':
      return (
        <>
          <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
          <path d="M5.5 15.5h-1a1.5 1.5 0 0 1-1.5-1.5V5.5A1.5 1.5 0 0 1 4.5 4H13a1.5 1.5 0 0 1 1.5 1.5v1" />
        </>
      );
    case 'check':
      return <path d="M5 12.5l4.5 4.5L19 7.5" />;
    case 'close':
      return <path d="M6 6l12 12M18 6L6 18" />;
    case 'chevronLeft':
      return <path d="M15 5.5L8.5 12 15 18.5" />;
    case 'chevronRight':
      return <path d="M9 5.5L15.5 12 9 18.5" />;
    case 'edit':
      return <path d="M4.5 16.5L15.5 5.5l3 3-11 11H4.5z" />;
    case 'alert':
      return (
        <>
          <path d="M12 4L3.5 19.5h17z" />
          <path d="M12 10v4.5M12 17h.01" />
        </>
      );
    case 'wifi':
      return (
        <>
          <path d="M4 9.5a12 12 0 0 1 16 0M7.2 13a7.5 7.5 0 0 1 9.6 0M10.3 16.5a3 3 0 0 1 3.4 0" />
          <circle cx="12" cy="19" r="0.8" fill="currentColor" stroke="none" />
        </>
      );
    case 'wifiOff':
      return (
        <>
          <path d="M4 9.5a12 12 0 0 1 16 0M8 13.5a7 7 0 0 1 8 0" />
          <path d="M4 4l16 16" />
        </>
      );
  }
}

export function LcIcon({ name, size = 20, className, label }: LcIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {renderGlyph(name)}
    </svg>
  );
}
