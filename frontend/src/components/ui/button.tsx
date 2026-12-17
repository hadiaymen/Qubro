import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

/** Pill buttons per the binding design: active-element fill, 2px border, label-lg. */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-gutter-sm whitespace-nowrap rounded-full border-2 font-label text-label-lg transition-colors duration-state-change focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40',
  {
    variants: {
      variant: {
        default: 'bg-active-element text-on-active-element border-primary-border hover:bg-secondary-border',
        secondary: 'bg-secondary-panel text-on-secondary-panel border-primary-border hover:bg-panel-highlight',
        outline: 'bg-secondary-panel text-on-secondary-panel border-secondary-border hover:bg-panel-highlight',
        ghost: 'border-transparent text-primary-text hover:bg-secondary-panel',
        /** Destructive stays monochrome (binding palette): main-bg fill, primary border. */
        destructive: 'bg-main-bg text-primary-text border-primary-border hover:bg-panel-highlight',
      },
      size: {
        default: 'px-gutter-lg py-gutter-sm',
        sm: 'px-gutter-md py-gutter-xs',
        lg: 'px-gutter-xl py-gutter-md',
        icon: 'h-11 w-11 rounded-[12px] p-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  },
);
Button.displayName = 'Button';
