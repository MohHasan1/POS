'use client'

import { Ellipsis, HandCoins, Settings } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import {
  isActivePath,
  NavigationDropdown,
  navigationLinkClass as baseLinkClass,
} from '@/components/ui/navigation-dropdown'
import type { Dictionary } from '@/lib/localization'
import { getAppNavigation, quickNavigationSurface } from '@/lib/app-navigation'
import type { MarketProfile } from '@/lib/market'
import { cn } from '@/lib/utils'

export function PrimaryNavigation({
  dictionary,
  marketConfigured,
  marketProfile,
}: {
  dictionary: Dictionary
  marketConfigured: boolean
  marketProfile: MarketProfile
}) {
  const pathname = usePathname()
  const { primary, money, manage, records, settings } = getAppNavigation(dictionary, marketProfile)

  if (!marketConfigured) {
    const item = settings[0]
    return (
      <nav aria-label="Primary" className="ml-auto flex items-center">
        <Link
          href={item.href}
          aria-current={isActivePath(pathname, item.href) ? 'page' : undefined}
          className={cn(
            baseLinkClass,
            isActivePath(pathname, item.href)
              ? 'bg-muted text-foreground'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          <item.icon className="size-4" aria-hidden="true" />
          <span>{item.label}</span>
        </Link>
      </nav>
    )
  }

  return (
    <nav aria-label="Primary" className="ml-auto flex min-w-0 items-center gap-1">
      {primary.map(({ href, icon: Icon, label }) => {
        const active = isActivePath(pathname, href)
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            aria-label={label}
            title={label}
            className={cn(
              baseLinkClass,
              quickNavigationSurface,
              active && 'border-input bg-accent',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            <span className="hidden lg:inline">{label}</span>
          </Link>
        )
      })}

      <NavigationDropdown compactIcon={HandCoins} icon={Ellipsis} items={money} label={dictionary.money} />
      <NavigationDropdown icon={Ellipsis} items={manage} label={dictionary.manage} />
      <NavigationDropdown icon={Ellipsis} items={records} label={dictionary.records} />
      <NavigationDropdown icon={Settings} items={settings} label={dictionary.settings} />
    </nav>
  )
}
