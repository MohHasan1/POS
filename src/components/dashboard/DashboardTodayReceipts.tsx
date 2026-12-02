import { Fragment } from 'react'

import { Card } from '@/components/ui/card'
import type { CashBalances } from '@/lib/cash'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { SalesDashboard } from '@/lib/service-board-types'

import { SalesOverviewValue } from './SalesOverviewSection'

function ReceiptFigure({ label, amount, detail, highlighted }: {
  label: string
  amount: string
  detail?: { label: string; amount: string }
  highlighted?: boolean
}) {
  return (
    <Card className={highlighted ? 'bg-muted/50 p-4' : 'p-4'}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">
        <SalesOverviewValue>{amount}</SalesOverviewValue>
      </p>
      {detail && (
        <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          <span>{detail.label}</span>
          <span className="tabular-nums"><SalesOverviewValue>{detail.amount}</SalesOverviewValue></span>
        </p>
      )}
    </Card>
  )
}

export function DashboardTodayReceipts({ receipts, payments, dictionary, market, locale }: {
  receipts: CashBalances
  payments: SalesDashboard['todayPayments']
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}) {
  const copy = dictionary.cashSummary
  const withVat = market.taxMode === 'saudiVat'
  const money = (value: number) => formatMoney(value, market, locale)
  const accounts = [
    { label: withVat ? copy.netCashReceived : copy.cashReceived, value: receipts.cashMinor },
    { label: withVat ? copy.netBankReceived : copy.bankReceived, value: receipts.bankMinor },
  ]
  const moneyIn = receipts.cashMinor + receipts.bankMinor
  const onlyExpenses = payments.totalMinor === payments.expensesMinor
  const totals = [
    { label: copy.salesReceived, amount: money(moneyIn) },
    {
      label: onlyExpenses ? copy.expensesPaid : dictionary.totalPaid,
      amount: money(payments.totalMinor),
      detail: onlyExpenses ? undefined : { label: copy.expensesPaid, amount: money(payments.expensesMinor) },
      operator: '−',
    },
    {
      label: copy.salesAfterPayments, amount: money(moneyIn - payments.totalMinor),
      operator: '=', highlighted: true,
    },
  ]

  return (
    <section aria-labelledby="today-receipts-heading" className="space-y-2">
      <h3 id="today-receipts-heading" className="text-sm font-medium">{dictionary.todaySalesReceipts}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {accounts.map(({ label, value }) => (
          <ReceiptFigure key={label} label={label} amount={money(value)} />
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
        {totals.map(({ operator, ...figure }) => (
          <Fragment key={figure.label}>
            {operator && <span aria-hidden="true" className="hidden self-center px-1 text-muted-foreground sm:block">{operator}</span>}
            <ReceiptFigure {...figure} />
          </Fragment>
        ))}
      </div>
    </section>
  )
}
