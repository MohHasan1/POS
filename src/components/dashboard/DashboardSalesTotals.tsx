import { Card } from '@/components/ui/card'
import type { Dictionary } from '@/lib/localization'
import { formatMoney } from '@/lib/money'
import type { SalesDashboard } from '@/lib/service-board-types'

import { SalesOverviewValue } from './SalesOverviewSection'

const totalsGrid = 'grid gap-3 sm:grid-cols-2 xl:grid-cols-4'

export function DashboardSalesTotals({ dashboard, dictionary, locale }: {
  dashboard: SalesDashboard
  dictionary: Dictionary
  locale: string
}) {
  const periods = [
    { label: dictionary.todaySales, metric: dashboard.today },
    { label: dictionary.monthSales, metric: dashboard.month },
    { label: dictionary.yearSales, metric: dashboard.year },
    { label: dictionary.allTimeSales, metric: dashboard.allTime },
  ]
  const usesVat = dashboard.market.taxMode === 'saudiVat'
  const count = new Intl.NumberFormat(locale)
  const money = (amount: number) => formatMoney(amount, dashboard.market, locale)

  return (
    <>
      <div className="space-y-2">
        {usesVat && <h3 className="text-sm font-medium">
          {dashboard.allTime.creditsMinor ? dictionary.invoiceCredit.afterCredits : dictionary.salesIncludingVat}
        </h3>}
        <div className={totalsGrid}>
          {periods.map(({ label, metric }) => (
            <Card key={label} className="p-4">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums">
                <SalesOverviewValue>{money(metric.totalMinor)}</SalesOverviewValue>
              </p>
              {metric.creditsMinor ? <p className="mt-1 text-xs text-muted-foreground">{dictionary.invoiceCredit.credits} · <SalesOverviewValue>{money(metric.creditsMinor)}</SalesOverviewValue></p> : null}
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>
                  <SalesOverviewValue>
                    {dictionary.invoiceCount.replace('{count}', count.format(metric.invoiceCount))}
                  </SalesOverviewValue>
                </span>
                <span>
                  <SalesOverviewValue>
                    {dictionary.averageSale.replace('{amount}', money(metric.averageMinor))}
                  </SalesOverviewValue>
                </span>
              </div>
            </Card>
          ))}
        </div>
      </div>
      {usesVat && (
        <section aria-labelledby="sales-excluding-vat" className="space-y-2">
          <h3 id="sales-excluding-vat" className="text-sm font-medium">{dictionary.salesExcludingVat}</h3>
          <div className={totalsGrid}>
            {periods.map(({ label, metric }) => (
              <Card key={label} className="p-4">
                <p className="text-xs font-medium text-muted-foreground">{label}</p>
                <p className="mt-2 text-2xl font-semibold tabular-nums">
                  <SalesOverviewValue>{money(metric.netMinor)}</SalesOverviewValue>
                </p>
              </Card>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
