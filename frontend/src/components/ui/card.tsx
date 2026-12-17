import * as React from 'react';
import { cn } from '../../lib/utils';

/** Export card: white surface-container, 1px outline-variant border, 12px radius. */
export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('bg-surface-container border border-outline-variant rounded-lg', className)} {...props} />;
}
export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-gutter-xs p-gutter-lg pb-gutter-sm', className)} {...props} />;
}
export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('font-headline text-headline-md text-on-surface', className)} {...props} />;
}
export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('font-body text-body-sm text-on-surface-variant', className)} {...props} />;
}
export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-gutter-lg pt-gutter-sm', className)} {...props} />;
}
