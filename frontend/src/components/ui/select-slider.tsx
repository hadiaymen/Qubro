import * as React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '../../lib/utils';
import { Icon } from '../common/Icon';

export const Select = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;
export function SelectTrigger({ className, children, ...props }: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger className={cn('flex h-10 w-full items-center justify-between rounded border border-outline-variant bg-surface-container-low px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary', className)} {...props}>
      {children}
      <SelectPrimitive.Icon><Icon name="expand_more" className="text-[18px] text-secondary-text" /></SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}
export function SelectContent({ className, children, ...props }: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content className={cn('z-50 overflow-hidden rounded-lg border border-outline-variant bg-surface-container shadow-lg', className)} {...props}>
        <SelectPrimitive.Viewport className="p-gutter-xs">{children}</SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}
export function SelectItem({ className, children, ...props }: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item className={cn('relative flex cursor-pointer items-center rounded-sm px-3 py-2 font-body text-body-sm text-on-surface outline-none data-[highlighted]:bg-surface-container-low data-[disabled]:opacity-40', className)} {...props}>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="ml-auto"><Icon name="check" className="text-[18px]" /></SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

/** Slider: surface-container-high track, primary range + thumb (export palette). */
export const Slider = React.forwardRef<React.ElementRef<typeof SliderPrimitive.Root>, React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>>(
  ({ className, 'aria-label': ariaLabel, ...props }, ref) => (
    <SliderPrimitive.Root ref={ref} className={cn('relative flex h-5 w-full touch-none select-none items-center', className)} {...props}>
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-surface-container-high">
        <SliderPrimitive.Range className="absolute h-full bg-primary" />
      </SliderPrimitive.Track>
      {/* The thumb carries role="slider", so the accessible name belongs on it, not the root. */}
      <SliderPrimitive.Thumb aria-label={ariaLabel} className="block h-4 w-4 rounded-full border border-outline-variant bg-surface-container shadow focus:outline-none" />
    </SliderPrimitive.Root>
  ),
);
Slider.displayName = 'Slider';
