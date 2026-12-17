import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

/** Monochrome status pills per the export design. */
const badgeVariants = cva('inline-flex items-center gap-1.5 rounded-full px-gutter-md py-gutter-xs font-label text-label-sm', {
  variants: {
    variant: {
      default: 'bg-surface-container-low text-on-surface border border-outline-variant',
      success: 'bg-primary text-on-primary',
      warning: 'bg-surface-container text-on-surface border border-dashed border-outline',
      danger: 'bg-error-container text-error border border-outline-variant',
      muted: 'bg-surface-container-low text-on-surface-variant',
    },
  },
  defaultVariants: { variant: 'default' },
});

export function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
