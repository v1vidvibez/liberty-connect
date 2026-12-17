# Bundled Local Assets (100% Offline)

Liberty Connect bundles all visual assets locally and never loads external image, font, or CDN URLs at runtime.

## Replacing Starter Placeholders (Zero Code Changes)

1. **Official ER:LC Map Image:**
   - Place your map image at `assets/map/erlc-map.png` (or `.webp` / `.jpg`), or configure its local path in the Host/Client map settings.
   - Until a matching map + guide pair produces 3+ verified `(street, postal)` anchors, live player markers and routing remain hidden with an explicit `Unverified` calibration notice.

2. **Road / Landmark / Postal Guide:**
   - Replace or extend `assets/map/starter-guide.json` matching `MapGuideSchema` (`packages/map-core/src/types.ts`).
   - Keep `expectedHandedness` (`1` or `-1`) aligned with your map image orientation.

3. **Custom Wallpapers & Department Insignia:**
   - Drop local `.png` / `.webp` / `.jpg` / `.svg` files into `assets/wallpapers/` and `assets/insignia/`.
   - Built-in procedural SVG fallbacks remain available if custom files are absent.
