import { cn } from '../../lib/utils';

/**
 * Material Symbols Outlined glyph — the binding design's icon font.
 * `name` is the exact glyph name used in the Stitch screens
 * (dashboard, memory, devices, view_in_ar, qr_code_2, analytics, …).
 */
export function Icon({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn('material-symbols-outlined text-[20px]', className)} aria-hidden="true">
      {name}
    </span>
  );
}

/**
 * QUBRO logo mark, recreated as SVG in the binding monochrome language
 * (the Stitch files embed the logo as a large base64 asset, which we do
 * not ship). Isometric cube matching the dashboard/workspace artwork.
 */
export function QubroMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 80" className={className} role="img" aria-label="QUBRO logo">
      <polygon points="50,8 84,27 84,57 50,74 16,57 16,27" fill="none" stroke="#F0F0F0" strokeWidth="5" />
      <polyline points="16,27 50,44 84,27" fill="none" stroke="#D5D5D5" strokeWidth="4" />
      <line x1="50" y1="44" x2="50" y2="74" stroke="#D5D5D5" strokeWidth="4" />
      <circle cx="50" cy="44" r="5" fill="#EEEEEE" />
    </svg>
  );
}

/** Device glyph for a node, from its real device label. */
export function deviceIcon(label: string): string {
  if (/ipad|tablet/i.test(label)) return 'tablet_mac';
  if (/iphone|android|pixel|galaxy|mobile|phone/i.test(label)) return 'smartphone';
  if (/macbook|mac|linux|windows|desktop|pc/i.test(label)) return 'laptop_mac';
  return 'devices';
}
