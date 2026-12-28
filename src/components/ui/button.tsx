import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Plus } from "lucide-react"
import Link from "next/link"
import type { ComponentProps, ReactNode } from "react"

const outlineVariant = "border-input bg-card text-foreground hover:bg-accent aria-expanded:bg-accent"
const successVariant = "bg-success text-success-foreground hover:bg-success-hover"

const buttonStyles = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap motion-safe:transition-colors outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline: outlineVariant,
        secondary:
          "border-input bg-secondary text-secondary-foreground hover:bg-accent aria-expanded:bg-accent",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive: "border-0 bg-destructive text-destructive-foreground hover:bg-destructive-hover",
        "destructive-subtle": "border-0 bg-destructive-muted text-destructive hover:bg-destructive-hover hover:text-destructive-foreground",
        cancel: outlineVariant,
        success: successVariant,
        add: successVariant,
        restock: "bg-[#385e7d] text-white hover:bg-[#2d506d] dark:bg-[#a5c6df] dark:text-[#162f44] dark:hover:bg-[#b6d4ec]",
        link: "text-primary underline underline-offset-4",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "min-h-11 gap-2 px-3.5 py-2",
        xl: "min-h-12 gap-2 px-4 py-2 text-base",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

type ButtonStyleProps = VariantProps<typeof buttonStyles>

function buttonVariants({ className, ...props }: ButtonStyleProps & { className?: string } = {}) {
  return cn(buttonStyles(props), className)
}

function Button({
  children,
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & ButtonStyleProps) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={typeof className === "function"
        ? (state) => buttonVariants({ variant, size, className: className(state) })
        : buttonVariants({ variant, size, className })}
      {...props}
    >
      {variant === "add" ? <AddButtonContent>{children}</AddButtonContent> : children}
    </ButtonPrimitive>
  )
}

function AddButtonContent({ children }: { children?: ReactNode }) {
  return (
    <>
      <Plus aria-hidden="true" data-icon="inline-start" />
      {children}
    </>
  )
}

function NavigationButtonLink({ children, className, size, ...props }: ComponentProps<typeof Link> & Pick<ButtonStyleProps, "size">) {
  return (
    <Link className={buttonVariants({ variant: "outline", size, className })} {...props}>
      {children}
    </Link>
  )
}

export { NavigationButtonLink, Button, buttonVariants }
