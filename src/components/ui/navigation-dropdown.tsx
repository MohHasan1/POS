'use client'

import { Menu } from '@base-ui/react/menu'
import { Check, ChevronDown, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { buttonVariants } from '@/components/ui/button'
import type { NavigationItem } from '@/lib/app-navigation'
import { cn } from '@/lib/utils'

export const navigationLinkClass = buttonVariants({
  variant: 'outline',
  className: 'min-w-8 rounded-md px-1.5 xl:px-2',
})

export const navigationCurrentClass = 'bg-accent text-accent-foreground ring-1 ring-inset ring-input'

export function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function NavigationDropdown({
  icon: Icon,
  items,
  label,
}: {
  icon: LucideIcon
  items: NavigationItem[]
  label: string
}) {
  const pathname = usePathname()
  const activeItem = items.filter(({ href }) => isActivePath(pathname, href))
    .sort((a, b) => b.href.length - a.href.length)[0]

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={label}
        title={label}
        className={cn(
          navigationLinkClass,
          activeItem && navigationCurrentClass,
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
        <span className="hidden xl:inline">{label}</span>
        <ChevronDown className="hidden size-3 xl:block" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" className="z-50 outline-none">
          <Menu.Popup className="min-w-56 max-w-[calc(100vw-1rem)] origin-[var(--transform-origin)] rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg outline-none motion-safe:transition-opacity motion-safe:duration-100 motion-safe:data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0">
            {items.map(({ href, icon: ItemIcon, label: itemLabel }) => (
              <Menu.LinkItem
                key={href}
                closeOnClick
                render={<Link href={href} />}
                aria-current={activeItem?.href === href ? 'page' : undefined}
                className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm outline-none aria-[current=page]:bg-accent aria-[current=page]:font-semibold data-highlighted:bg-muted data-highlighted:text-foreground data-highlighted:ring-1 data-highlighted:ring-inset data-highlighted:ring-ring"
              >
                <ItemIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                {itemLabel}
                {activeItem?.href === href && <Check className="ml-auto size-4 shrink-0" aria-hidden="true" />}
              </Menu.LinkItem>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
