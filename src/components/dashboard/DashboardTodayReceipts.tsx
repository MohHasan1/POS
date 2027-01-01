import { MoneyOutBreakdown } from '@/components/cash/MoneyOutBreakdown'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { CashBalances } from '@/lib/cash'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { SalesDashboard } from '@/lib/service-board-types'

import { SalesOverviewValue } from './SalesOverviewSection'

export function DashboardTodayReceipts({ receipts, payments, moneyOut, dictionary, market, locale }: {
  receipts: CashBalances
  payments: SalesDashboard['todayPayments']
  moneyOut?: SalesDashboard['todayMoneyOut']
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}) {
  const copy = dictionary.cashSummary
  const withVat = market.taxMode === 'saudiVat'
  const amount = (value: number) => <SalesOverviewValue>{formatMoney(value, market, locale)}</SalesOverviewValue>
  const adjustments = payments.salesPaymentAdjustments
  const groups = [
    {
      title: dictionary.total,
      receivedLabel: withVat ? dictionary.reportSalesReceivedExcludingVat : copy.salesReceived,
      received: receipts.cashMinor + receipts.bankMinor,
      paid: payments.totalMinor,
      adjustment: adjustments ? adjustments.cashMinor + adjustments.bankMinor : 0,
      refund: payments.refunds && payments.refunds.cashMinor + payments.refunds.bankMinor,
      expenses: payments.totalMinor === payments.expensesMinor ? undefined : payments.expensesMinor,
    },
    {
      title: dictionary.payrollCash,
      receivedLabel: withVat ? copy.netCashReceived : copy.cashReceived,
      received: receipts.cashMinor,
      paid: payments.byAccount.cashMinor,
      adjustment: adjustments?.cashMinor ?? 0,
      refund: payments.refunds?.cashMinor,
    },
    {
      title: dictionary.payrollBank,
      receivedLabel: withVat ? copy.netBankReceived : copy.bankReceived,
      received: receipts.bankMinor,
      paid: payments.byAccount.bankMinor,
      adjustment: adjustments?.bankMinor ?? 0,
      refund: payments.refunds?.bankMinor,
    },
  ]

  return (
    <section aria-labelledby="today-receipts-heading" className="space-y-2">
      <h3 id="today-receipts-heading" className="text-sm font-medium">{dictionary.todaySalesReceipts}</h3>
      {moneyOut && <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm tabular-nums">
        <strong>{dictionary.funding.moneyOut} {amount(moneyOut.totalMinor)}</strong>
        <span>{dictionary.funding.registerAmount} {amount(moneyOut.registerMinor)}</span>
        <span>{dictionary.funding.otherFunds} {amount(moneyOut.otherFundsMinor)}</span>
      </div>}
      <div className="grid gap-3 md:grid-cols-3">
        {groups.map(({ title, receivedLabel, received, paid, adjustment, expenses, refund }) => (
          <Card key={title}>
            <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
            <CardContent>
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">{receivedLabel}</dt>
                  <dd className="shrink-0 tabular-nums">{amount(received)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">{dictionary.funding.cashOnly}</dt>
                  <dd className="shrink-0 tabular-nums">{amount(paid)}</dd>
                </div>
                {refund !== undefined && (
                  <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                    <dt>{copy.refundsPaid}</dt>
                    <dd className="shrink-0 tabular-nums">{amount(refund)}</dd>
                  </div>
                )}
                {expenses !== undefined && (
                  <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                    <dt>{copy.expensesPaid}</dt>
                    <dd className="shrink-0 tabular-nums">{amount(expenses)}</dd>
                  </div>
                )}
                {adjustment !== 0 && (
                  <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                    <dt>{copy.salesPaymentAdjustments}</dt>
                    <dd className="shrink-0 tabular-nums">{amount(adjustment)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-2 border-t pt-2 font-semibold">
                  <dt>{dictionary.reportMoneyLeft}</dt>
                  <dd className="shrink-0 tabular-nums">{amount(received - paid + adjustment)}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        ))}
      </div>
      {moneyOut && <MoneyOutBreakdown out={moneyOut} money={amount} dictionary={dictionary} />}
    </section>
  )
}
