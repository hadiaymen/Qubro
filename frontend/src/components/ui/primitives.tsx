import * as React from 'react';
import * as LabelPrimitive from '@radix-ui/react-label';
import * as ProgressPrimitive from '@radix-ui/react-progress';
import * as SeparatorPrimitive from '@radix-ui/react-separator';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '../../lib/utils';
import { Icon } from '../common/Icon';

export const Label = React.forwardRef<React.ElementRef<typeof LabelPrimitive.Root>, React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root>>(
  ({ className, ...props }, ref) => (
    <LabelPrimitive.Root ref={ref} className={cn('mb-gutter-xs block font-label text-label-md text-on-surface-variant', className)} {...props} />
  ),
);
Label.displayName = 'Label';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn('h-10 w-full rounded border border-outline-variant bg-surface-container-low px-3 py-2 font-body text-body-sm text-on-surface placeholder:text-muted-text focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary', className)}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

/**
 * Progress per the export design: surface-container-low track, primary
 * fill, pill. `tone` is kept for call-site compatibility; every tone is
 * monochrome in the export palette.
 */
export const Progress = React.forwardRef<
  React.ElementRef<typeof ProgressPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root> & { tone?: 'gradient' | 'teal' | 'violet' }
>(({ className, value, tone: _tone, ...props }, ref) => (
  <ProgressPrimitive.Root ref={ref} className={cn('relative h-2 w-full overflow-hidden rounded-full border border-outline-variant bg-surface-container-low', className)} {...props}>
    <ProgressPrimitive.Indicator
      className="h-full rounded-full bg-primary transition-transform duration-surface-enter"
      style={{ transform: `translateX(-${100 - Math.min(100, Math.max(0, value ?? 0))}%)` }}
    />
  </ProgressPrimitive.Root>
));
Progress.displayName = 'Progress';

export const Separator = React.forwardRef<React.ElementRef<typeof SeparatorPrimitive.Root>, React.ComponentPropsWithoutRef<typeof SeparatorPrimitive.Root>>(
  ({ className, orientation = 'horizontal', ...props }, ref) => (
    <SeparatorPrimitive.Root ref={ref} orientation={orientation} className={cn('shrink-0 bg-outline-variant', orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px', className)} {...props} />
  ),
);
Separator.displayName = 'Separator';

/** Switch: 48x28 pill, primary fill + white thumb when on. */
export const Switch = React.forwardRef<React.ElementRef<typeof SwitchPrimitive.Root>, React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>>(
  ({ className, ...props }, ref) => (
    <SwitchPrimitive.Root
      ref={ref}
      className={cn('h-7 w-12 shrink-0 rounded-full border border-outline-variant bg-surface-container-high p-0.5 transition-colors duration-state-change data-[state=checked]:border-primary data-[state=checked]:bg-primary', className)}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block h-5 w-5 translate-x-0 rounded-full bg-surface-container shadow transition-transform duration-state-change data-[state=checked]:translate-x-5" />
    </SwitchPrimitive.Root>
  ),
);
Switch.displayName = 'Switch';

export const Tabs = TabsPrimitive.Root;
export const TabsList = React.forwardRef<React.ElementRef<typeof TabsPrimitive.List>, React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>>(
  ({ className, ...props }, ref) => (
    <TabsPrimitive.List ref={ref} className={cn('inline-flex max-w-full flex-wrap items-center gap-gutter-xs rounded-lg border border-outline-variant bg-surface-container-low p-gutter-xs', className)} {...props} />
  ),
);
TabsList.displayName = 'TabsList';
export const TabsTrigger = React.forwardRef<React.ElementRef<typeof TabsPrimitive.Trigger>, React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>>(
  ({ className, ...props }, ref) => (
    <TabsPrimitive.Trigger ref={ref} className={cn('rounded-sm px-3 py-1.5 font-label text-label-md text-on-surface-variant transition-colors duration-state-change hover:text-on-surface data-[state=active]:bg-surface-container data-[state=active]:text-on-surface data-[state=active]:shadow-sm', className)} {...props} />
  ),
);
TabsTrigger.displayName = 'TabsTrigger';
export const TabsContent = TabsPrimitive.Content;

export function Alert({ className, tone = 'danger', children }: React.HTMLAttributes<HTMLDivElement> & { tone?: 'danger' | 'warning' | 'info' }) {
  const tones = {
    danger: 'border border-outline-variant bg-error-container',
    warning: 'border border-dashed border-outline bg-surface-container',
    info: 'border border-outline-variant bg-surface-container',
  };
  const icons = { danger: 'error', warning: 'warning', info: 'check_circle' };
  return (
    <div role="alert" className={cn('flex items-start gap-gutter-sm rounded-lg px-gutter-md py-3 font-body text-body-sm text-on-surface', tones[tone], className)}>
      <Icon name={icons[tone]} className="mt-0.5 shrink-0 text-[18px]" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
