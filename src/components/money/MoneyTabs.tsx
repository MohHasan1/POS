'use client'

import { usePathname } from 'next/navigation'

import { SectionNavigation } from '@/components/ui/section-navigation'
import { getMoneyNavigation } from '@/lib/app-navigation'
import type { Dictionary } from '@/lib/localization'

export function MoneyTabs({ dictionary }: { dictionary: Dictionary }) {
  const pathname = usePathname()
  return <SectionNavigation label={dictionary.money} activeHref={pathname} items={getMoneyNavigation(dictionary)} />
}
