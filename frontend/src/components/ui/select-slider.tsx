import * as React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '../../lib/utils';
import { Icon } from '../common/Icon';

export const Select = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;
export function SelectTrigger({ className, children, ...props }: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger className={cn('flex h-10 w-full items-center justify-between rounded-full border-2 border-secondary-border bg-secondary-panel px-gutter-md font-body text-body-md text-primary-text focus:outline-none focus:border-primary-border', className)} {...props}>
      {children}
      <SelectPrimitive.Icon><Icon name="expand_more" className="text-[18px] text-secondary-text" /></SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}
export function SelectContent({ className, children, ...props }: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content className={cn('z-50 overflow-hidden rounded-md border-2 border-primary-border bg-primary-panel', className)} {...props}>
        <SelectPrimitive.Viewport className="p-gutter-xs">{children}</SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}
export function SelectItem({ className, children, ...props }: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item className={cn('relative flex cursor-pointer items-center rounded-full px-gutter-md py-gutter-sm font-body text-body-md text-primary-text outline-none data-[highlighted]:bg-secondary-panel', className)} {...props}>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="ml-auto"><Icon name="check" className="text-[18px]" /></SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

/** Slider: secondary-panel track, active-element range + thumb (binding palette). */
export const Slider = React.forwardRef<React.ElementRef<typeof SliderPrimitive.Root>, React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>>(
  ({ className, ...props }, ref) => (
    <SliderPrimitive.Root ref={ref} className={cn('relative flex h-5 w-full touch-none select-none items-center', className)} {...props}>
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-secondary-panel border border-secondary-border">
        <SliderPrimitive.Range className="absolute h-full bg-active-element" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb className="block h-4 w-4 rounded-full border-2 border-primary-border bg-active-element focus:outline-none" />
    </SliderPrimitive.Root>
  ),
);
Slider.displayName = 'Slider';
