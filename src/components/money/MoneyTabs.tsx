'use client'

import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import { usePathname } from 'next/navigation'

import { SectionNavigation } from '@/components/ui/section-navigation'
import type { Dictionary } from '@/lib/localization'

export function MoneyTabs({ dictionary }: { dictionary: Dictionary }) {
  const pathname = usePathname()
  const tabs = [
    { href: '/money/owed-to-us', icon: ArrowDownLeft, label: dictionary.owedToUs },
    { href: '/money/we-owe', icon: ArrowUpRight, label: dictionary.weOwe },
  ]
  return <SectionNavigation label={dictionary.money} activeHref={pathname} items={tabs} />
}
