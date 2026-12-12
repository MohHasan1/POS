import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Dictionary } from '@/lib/localization'
import { salesReceivedAfterRefunds, type CashBalances, type SalesPaymentsByAccount } from '@/lib/cash'

export function ReportSalesPayments({ payments, dictionary, money, excludesVat, moneyAdded }: {
  payments: SalesPaymentsByAccount
  dictionary: Dictionary
  money: (value: number) => string
  excludesVat: boolean
  moneyAdded?: CashBalances
}) {
  const copy = dictionary.cashSummary
  const salesLabel = excludesVat ? dictionary.reportSalesReceivedExcludingVat : dictionary.cashSummary.salesReceived
  const afterRefundsLabel = excludesVat ? copy.netSalesAfterRefunds : copy.salesAfterRefunds
  const groups = [
    { title: dictionary.total, totals: payments.total, added: moneyAdded && moneyAdded.cashMinor + moneyAdded.bankMinor },
    { title: dictionary.payrollCash, totals: payments.cash, added: moneyAdded?.cashMinor },
    { title: dictionary.payrollBank, totals: payments.bank, added: moneyAdded?.bankMinor },
  ]

  return (
    <section className="space-y-3 professional-report-section" aria-labelledby="report-sales-payments-heading">
      <h2 id="report-sales-payments-heading" className="font-semibold">{dictionary.reportSalesPayments}</h2>
      <div className="grid gap-3 sm:grid-cols-3 print:grid-cols-3">
        {groups.map(({ title, totals, added }) => (
          <Card key={title} className="report-avoid-break">
            <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
            <CardContent>
              <dl className="space-y-2 text-sm">
                {([
                  [salesLabel, totals.salesMinor],
                  ...(payments.total.refundsMinor ? [
                    [copy.refundsPaid, totals.refundsMinor ?? 0] as const,
                    [afterRefundsLabel, salesReceivedAfterRefunds(totals)] as const,
                  ] : []),
                  ...(totals.salesPaymentAdjustmentMinor
                    ? [[copy.salesPaymentAdjustments, totals.salesPaymentAdjustmentMinor] as const] : []),
                  ...(added === undefined ? [] : [[copy.moneyAdded, added] as const]),
                  [copy.expensesPaid, totals.expensesMinor],
                  [copy.moneyPaidToPeople, totals.peopleMinor],
                  [dictionary.totalPaid, totals.paidMinor],
                ] as const).map(([label, amount]) => (
                  <div key={label} className="flex flex-wrap justify-between gap-x-2">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className={label === afterRefundsLabel ? 'font-semibold tabular-nums' : 'tabular-nums'}>{money(amount)}</dd>
                  </div>
                ))}
                <div className="flex flex-wrap justify-between gap-x-2 border-t pt-2 font-semibold">
                  <dt>{dictionary.reportMoneyLeft}</dt>
                  <dd className="tabular-nums">{money(totals.remainingMinor)}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{dictionary.reportSalesPaymentsHelp}</p>
    </section>
  )
}
