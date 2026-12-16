import Link from 'next/link'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { buttonVariants } from '@/components/ui/button'
import { getAppNavigation, type NavigationItem } from '@/lib/app-navigation'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'

function QuickActionLink({ item, primary }: { item: NavigationItem; primary?: boolean }) {
  const { href, icon: Icon, label } = item
  return (
    <Link href={href} className={buttonVariants({
      variant: primary ? 'secondary' : 'outline',
      className: primary
        ? 'h-auto min-h-12 min-w-0 justify-start whitespace-normal py-2.5 text-left'
        : 'h-auto min-h-9 w-full min-w-0 justify-start whitespace-normal py-1.5 text-left',
    })}>
      <Icon aria-hidden="true" />
      <span className="min-w-0 wrap-anywhere">{label}</span>
    </Link>
  )
}

export function DashboardQuickActions({ dictionary, market }: { dictionary: Dictionary; market: MarketProfile }) {
  const { primary, money, inventory, manage, records, settings } = getAppNavigation(dictionary, market)
  const groups = [
    { label: dictionary.money, items: money },
    { label: dictionary.inventory, items: inventory },
    { label: dictionary.manage, items: manage },
    { label: dictionary.records, items: records },
    { label: dictionary.settings, items: settings },
  ]

  return (
    <section aria-labelledby="quick-actions-heading" className="space-y-3">
      <h2 id="quick-actions-heading" className="text-sm font-medium">{dictionary.quickActions}</h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {primary.map((item) => <QuickActionLink key={item.href} item={item} primary />)}
      </div>
      <div className="grid grid-cols-2 items-start gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {groups.map(({ label, items }) => (
          <Card key={label}>
            <CardHeader className="px-3 py-2.5"><CardTitle className="text-sm">{label}</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-1 gap-1.5 px-2.5 pb-3">
              {items.map((item) => <QuickActionLink key={item.href} item={item} />)}
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  )
}
