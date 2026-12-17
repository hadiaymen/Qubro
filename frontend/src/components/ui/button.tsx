import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

/** Export buttons: rounded (8px), primary zinc fill / white secondary, label-lg. */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-gutter-sm whitespace-nowrap rounded border font-label text-label-lg transition-colors duration-state-change focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40',
  {
    variants: {
      variant: {
        default: 'bg-primary text-on-primary border-primary hover:opacity-90',
        secondary: 'bg-surface-container text-on-surface border-outline-variant hover:bg-surface-container-low',
        outline: 'bg-surface-container text-on-surface border-outline-variant hover:bg-surface-container-low',
        ghost: 'border-transparent text-on-surface hover:bg-surface-container-low',
        /** Destructive stays monochrome (export error token #27272A on white). */
        destructive: 'bg-surface-container text-error border-outline-variant hover:bg-error-container',
      },
      size: {
        default: 'px-gutter-md py-2',
        sm: 'px-3 py-1.5',
        lg: 'px-gutter-lg py-2.5',
        icon: 'h-9 w-9 rounded p-0',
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
