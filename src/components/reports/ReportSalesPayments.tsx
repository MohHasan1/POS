import { MoneyOutBreakdown, RegisterBreakdown } from '@/components/cash/MoneyOutBreakdown'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Dictionary } from '@/lib/localization'
import { salesReceivedAfterRefunds, type CashBalances, type SalesPaymentsByAccount } from '@/lib/cash'

export function ReportSalesPayments({ payments, dictionary, money, excludesVat, moneyAdded, print }: {
  payments: SalesPaymentsByAccount
  dictionary: Dictionary
  money: (value: number) => string
  excludesVat: boolean
  moneyAdded?: CashBalances
  print?: boolean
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
      {payments.moneyOut && <>
        <p className="flex flex-wrap justify-between gap-2 rounded-lg bg-muted/50 p-3 font-semibold">
          {dictionary.funding.moneyOut}
          <span className="tabular-nums">{money(payments.moneyOut.totalMinor)}</span>
        </p>
        <MoneyOutBreakdown out={payments.moneyOut} dictionary={dictionary} money={money} print={print}>
          {payments.register && <RegisterBreakdown register={payments.register} withVat={excludesVat}
            dictionary={dictionary} money={money} />}
        </MoneyOutBreakdown>
        <h3 className="text-sm font-medium">{dictionary.funding.cashOnly}</h3>
      </>}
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
