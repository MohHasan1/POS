'use client'

import { Boxes, BriefcaseBusiness, ClipboardList, HandCoins, Settings } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import {
  isActivePath,
  NavigationDropdown,
  navigationCurrentClass,
  navigationLinkClass as baseLinkClass,
} from '@/components/ui/navigation-dropdown'
import type { Dictionary } from '@/lib/localization'
import { getAppNavigation } from '@/lib/app-navigation'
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
  const { primary, money, inventory, manage, records, settings } = getAppNavigation(dictionary, marketProfile)

  if (!marketConfigured) {
    const item = settings[0]
    return (
      <nav aria-label={dictionary.primaryNavigation} className="ml-auto flex items-center">
        <Link
          href={item.href}
          aria-current={isActivePath(pathname, item.href) ? 'page' : undefined}
          className={cn(
            baseLinkClass,
            isActivePath(pathname, item.href) && navigationCurrentClass,
          )}
        >
          <item.icon className="size-4" aria-hidden="true" />
          <span>{item.label}</span>
        </Link>
      </nav>
    )
  }

  return (
    <nav aria-label={dictionary.primaryNavigation} className="order-last flex w-full min-w-0 items-center justify-between gap-1 sm:order-none sm:ml-auto sm:w-auto sm:justify-start">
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
              active && navigationCurrentClass,
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            <span className="hidden xl:inline">{label}</span>
          </Link>
        )
      })}

      <NavigationDropdown icon={HandCoins} items={money} label={dictionary.money} />
      <NavigationDropdown icon={Boxes} items={inventory} label={dictionary.inventory} />
      <NavigationDropdown icon={BriefcaseBusiness} items={manage} label={dictionary.manage} />
      <NavigationDropdown icon={ClipboardList} items={records} label={dictionary.records} />
      <NavigationDropdown icon={Settings} items={settings} label={dictionary.settings} />
    </nav>
  )
}
