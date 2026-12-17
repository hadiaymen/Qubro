import { cn } from '../../lib/utils';

/**
 * Material Symbols Outlined glyph — the export design's icon font.
 * `name` is the exact glyph name used in the Stitch export screens
 * (dashboard, memory, devices, view_in_ar, qr_code_2, bolt, …).
 * The embedded subset in styles/index.css carries every glyph used
 * in src; regenerate it if a new glyph is added.
 */
export function Icon({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn('material-symbols-outlined text-[20px]', className)} aria-hidden="true">
      {name}
    </span>
  );
}

/**
 * QUBRO logo mark, recreated as clean inline SVG from the export's
 * embedded PNG (1278x1230, ~442 KB base64 — not shipped): a bold
 * charcoal "Q" ring open at the lower right, with a rounded
 * triangular tail. Inherits `currentColor`.
 */
export function QubroMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label="QUBRO logo">
      <path d="M 70.5 66.6 A 32 32 0 1 0 32.5 75" fill="none" stroke="currentColor" strokeWidth="15" />
      <path
        d="M 57.5 55.5 Q 62 52.5 68 55.5 L 89 67 Q 95.5 70.5 91.5 76.5 L 72 93.5 Q 66.5 98 62.5 91.5 L 53 65 Q 51 58.5 57.5 55.5 Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Logo tile per the export: surface-container-low, outline-variant border, rounded. */
export function LogoTile({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded border border-outline-variant bg-surface-container-low p-1 text-primary',
        className,
      )}
    >
      <QubroMark className="h-full w-full" />
    </span>
  );
}

/** Device glyph for a node, from its real device label. */
export function deviceIcon(label: string): string {
  if (/ipad|tablet/i.test(label)) return 'tablet_mac';
  if (/iphone|android|pixel|galaxy|mobile|phone/i.test(label)) return 'smartphone';
  if (/macbook|mac|linux|windows|desktop|pc/i.test(label)) return 'laptop_mac';
  return 'devices';
}
