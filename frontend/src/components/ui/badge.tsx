import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

/** Monochrome status pills per the binding design. */
const badgeVariants = cva('inline-flex items-center gap-1.5 rounded-full px-gutter-md py-gutter-xs font-label text-label-sm', {
  variants: {
    variant: {
      default: 'bg-secondary-panel text-primary-text border-2 border-secondary-border',
      success: 'bg-active-element text-on-active-element',
      warning: 'bg-secondary-panel text-primary-text border-2 border-dashed border-secondary-border',
      danger: 'bg-main-bg text-primary-text border-2 border-primary-border',
      muted: 'bg-inactive-element text-on-inactive-element',
    },
  },
  defaultVariants: { variant: 'default' },
});

export function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
