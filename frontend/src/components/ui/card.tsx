import * as React from 'react';
import { cn } from '../../lib/utils';

/** Primary panel per the binding design: #303030, 4px #F0F0F0 border, 20px radius. */
export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('bg-primary-panel border-4 border-primary-border rounded-lg', className)} {...props} />;
}
export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-gutter-xs p-gutter-lg pb-gutter-sm', className)} {...props} />;
}
export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('font-headline text-headline-md text-primary-text', className)} {...props} />;
}
export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('font-body text-body-sm text-secondary-text', className)} {...props} />;
}
export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-gutter-lg pt-gutter-sm', className)} {...props} />;
}
