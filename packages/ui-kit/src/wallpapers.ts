export interface ProceduralWallpaper {
  id: string;
  name: string;
  themeHint: 'dark' | 'light';
  dataUrl: string;
}

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const PROCEDURAL_WALLPAPERS: readonly ProceduralWallpaper[] = [
  {
    id: 'aurora-slate',
    name: 'Aurora Slate',
    themeHint: 'dark',
    dataUrl: svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1200">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#07101f"/>
            <stop offset="55%" stop-color="#0f2544"/>
            <stop offset="100%" stop-color="#081221"/>
          </linearGradient>
          <radialGradient id="r1" cx="0.2" cy="0.25" r="0.6">
            <stop offset="0%" stop-color="#2563eb" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="#2563eb" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="r2" cx="0.85" cy="0.72" r="0.55">
            <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="800" height="1200" fill="url(#g)"/>
        <rect width="800" height="1200" fill="url(#r1)"/>
        <rect width="800" height="1200" fill="url(#r2)"/>
      </svg>`,
    ),
  },
  {
    id: 'liberty-dusk',
    name: 'Liberty Dusk',
    themeHint: 'dark',
    dataUrl: svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1200">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#13162b"/>
            <stop offset="55%" stop-color="#232248"/>
            <stop offset="100%" stop-color="#0d1322"/>
          </linearGradient>
        </defs>
        <rect width="800" height="1200" fill="url(#g)"/>
        <path d="M0 780 Q240 690 480 760 T800 720 L800 1200 L0 1200 Z" fill="#1b2442" opacity="0.65"/>
        <path d="M0 910 Q280 830 560 900 T800 880 L800 1200 L0 1200 Z" fill="#0e162a" opacity="0.85"/>
      </svg>`,
    ),
  },
  {
    id: 'pine-ridge',
    name: 'Pine Ridge',
    themeHint: 'dark',
    dataUrl: svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1200">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#081a18"/>
            <stop offset="60%" stop-color="#0f3430"/>
            <stop offset="100%" stop-color="#071315"/>
          </linearGradient>
        </defs>
        <rect width="800" height="1200" fill="url(#g)"/>
        <circle cx="620" cy="240" r="220" fill="#10b981" opacity="0.16"/>
        <path d="M0 840 L220 710 L460 830 L680 690 L800 780 L800 1200 L0 1200 Z" fill="#0b2421" opacity="0.7"/>
      </svg>`,
    ),
  },
  {
    id: 'amber-horizon',
    name: 'Amber Horizon',
    themeHint: 'dark',
    dataUrl: svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1200">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1e1518"/>
            <stop offset="50%" stop-color="#36211e"/>
            <stop offset="100%" stop-color="#0d111a"/>
          </linearGradient>
        </defs>
        <rect width="800" height="1200" fill="url(#g)"/>
        <circle cx="400" cy="460" r="260" fill="#f59e0b" opacity="0.18"/>
      </svg>`,
    ),
  },
  {
    id: 'harbor-mist',
    name: 'Harbor Mist',
    themeHint: 'light',
    dataUrl: svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1200">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#dbeafe"/>
            <stop offset="55%" stop-color="#e0f2fe"/>
            <stop offset="100%" stop-color="#f1f5f9"/>
          </linearGradient>
        </defs>
        <rect width="800" height="1200" fill="url(#g)"/>
        <circle cx="180" cy="260" r="240" fill="#60a5fa" opacity="0.22"/>
        <circle cx="650" cy="860" r="260" fill="#38bdf8" opacity="0.2"/>
      </svg>`,
    ),
  },
  {
    id: 'clean-daylight',
    name: 'Clean Daylight',
    themeHint: 'light',
    dataUrl: svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1200">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f8fafc"/>
            <stop offset="100%" stop-color="#e2e8f0"/>
          </linearGradient>
        </defs>
        <rect width="800" height="1200" fill="url(#g)"/>
        <path d="M0 900 Q360 800 800 920 L800 1200 L0 1200 Z" fill="#cbd5e1" opacity="0.45"/>
      </svg>`,
    ),
  },
];

export function getWallpaperById(id: string): ProceduralWallpaper {
  return PROCEDURAL_WALLPAPERS.find((w) => w.id === id) ?? PROCEDURAL_WALLPAPERS[0]!;
}
