import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'

import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function SectionNavigation({ label, activeHref, items }: {
  label: string
  activeHref: string
  items: readonly { href: string; label: string; icon?: LucideIcon }[]
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {items.map(({ href, label, icon: Icon }) => {
        const current = href === activeHref
        return (
          <Link key={href} href={href} aria-current={current ? 'page' : undefined}
            className={cn(buttonVariants({ variant: current ? 'default' : 'outline' }),
              'h-auto min-h-8 max-w-full py-1.5 whitespace-normal')}>
            {Icon && <Icon aria-hidden="true" />}
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
