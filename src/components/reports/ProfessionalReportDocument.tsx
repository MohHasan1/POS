import type { BusinessReport } from '@/lib/business-report-types'
import { formatMarketDateTime } from '@/lib/calendar'
import type { Dictionary, Locale } from '@/lib/localization'
import { localizedName, marketLocale, normalizedTranslations } from '@/lib/market'
import { formatMoney, formatQuantity } from '@/lib/money'
import type { SalesPaymentsByAccount } from '@/lib/cash'

import { ProfessionalReportLayout, ProfessionalReportMetrics } from './ProfessionalReportLayout'
import { ProfitBySource } from './ProfitBySource'
import { ReportSalesPayments } from './ReportSalesPayments'

export function ProfessionalReportDocument({
  dictionary,
  employeeName,
  locale,
  periodLabel,
  rangeLabel,
  report,
  salesPayments,
}: {
  dictionary: Dictionary
  employeeName?: string
  locale: Locale
  periodLabel: string
  rangeLabel: string
  report: BusinessReport
  salesPayments: SalesPaymentsByAccount
}) {
  const displayLocale = marketLocale(report.market, locale)
  const money = (value: number) => formatMoney(value, report.market, displayLocale)
  const number = (value: number) => new Intl.NumberFormat(displayLocale, { maximumFractionDigits: 2 }).format(value)
  const isDaily = report.filter.period === 'today' || report.filter.period === 'yesterday'
  const { capitalRecovery } = report
  const vatSummary: Array<[string, string]> =
    report.market.taxMode === 'saudiVat'
      ? [[dictionary.vatCollected, money(report.summary.vatMinor)]]
      : []
  const calculationSummary: Array<[string, string]> = isDaily
    ? [
        [report.summary.creditsMinor ? dictionary.invoiceCredit.afterCredits : dictionary.grossSales, money(report.summary.grossSalesMinor)],
        [dictionary.directCosts, money(report.summary.directCostMinor)],
        [dictionary.grossProfit, money(report.summary.grossProfitMinor)],
        [dictionary.commissionEarned, money(report.summary.commissionEarnedMinor)],
        [dictionary.salesContribution, money(report.summary.salesContributionMinor)],
      ]
    : [
        [report.summary.creditsMinor ? dictionary.invoiceCredit.afterCredits : dictionary.grossSales, money(report.summary.grossSalesMinor)],
        [dictionary.netSales, money(report.summary.netSalesMinor)],
        [dictionary.directCosts, money(report.summary.directCostMinor)],
        [dictionary.grossProfit, money(report.summary.grossProfitMinor)],
        [dictionary.commissionEarned, money(report.summary.commissionEarnedMinor)],
        [dictionary.salesContribution, money(report.summary.salesContributionMinor)],
        [dictionary.salaryConfirmed, money(report.summary.salaryEarnedMinor)],
        [dictionary.profitBeforeOperatingExpenses, money(report.summary.profitBeforeOperatingExpensesMinor)],
        [dictionary.operatingExpenses, money(report.summary.expenseMinor)],
        [dictionary.operatingProfit, money(report.summary.operatingProfitMinor)],
      ]
  const activitySummary: Array<[string, string]> = [
    [dictionary.invoices, number(report.summary.invoiceCount)],
    [dictionary.averageInvoicesPerDay, number(report.summary.averageInvoicesPerDay)],
    [dictionary.averageInvoice, money(report.summary.averageInvoiceMinor)],
    ...vatSummary,
  ]
  const paymentSummary: Array<[string, string]> = isDaily
    ? []
    : [
        [dictionary.payrollPaid, money(report.summary.payrollPaidMinor)],
        [dictionary.paidBills, money(report.summary.billPaidMinor)],
        [dictionary.unpaidBills, money(report.summary.billUnpaidMinor)],
        [dictionary.totalExpenses, money(report.summary.totalExpenseMinor)],
      ]
  const capitalSummary: Array<[string, string]> = [
    [dictionary.capitalExpenseTotal, money(report.summary.capitalExpenseMinor)],
  ]
  if (capitalRecovery) {
    capitalSummary.push(
      [dictionary.operatingProfit, money(report.summary.operatingProfitMinor)],
      [dictionary.profitNeededToBreakEven, money(capitalRecovery.profitNeededMinor)],
      [dictionary.profitAboveBreakEven, money(capitalRecovery.profitAboveBreakEvenMinor)],
    )
  }
  const moneySummary: Array<[string, string]> = [
    [dictionary.owedToUsAtPeriodEnd, money(report.summary.owedToUsMinor)],
    [dictionary.moneyReceivedInPeriod, money(report.summary.moneyReceivedMinor)],
    [dictionary.weOweAtPeriodEnd, money(report.summary.weOweMinor)],
    [dictionary.moneyPaidInPeriod, money(report.summary.moneyPaidMinor)],
  ]
  const summaryGroups = [
    { items: calculationSummary, title: dictionary.profitCalculation },
    { items: activitySummary, title: dictionary.salesActivity },
    ...(isDaily ? [] : [
      { items: paymentSummary, title: dictionary.paymentsAndExpenses },
      {
        items: capitalSummary,
        title: capitalRecovery ? dictionary.annualCapitalRecovery : dictionary.capitalExpenses,
      },
    ]),
    { items: moneySummary, title: dictionary.money },
  ]

  return (
    <ProfessionalReportLayout
      dictionary={dictionary}
      displayLocale={displayLocale}
      headerDetail={employeeName && `${dictionary.employeeDetails}: ${employeeName}`}
      headerNote={employeeName ? dictionary.employeeFilterHint : undefined}
      periodLabel={periodLabel}
      rangeLabel={rangeLabel}
      report={report}
      title={dictionary.professionalBusinessReport}
    >
      <section className="professional-report-section">
        <h2 className="mb-2 text-base font-bold">{dictionary.reportSummary}</h2>
        <div className="space-y-3">
          {summaryGroups.map(({ items, title }) => (
            <ProfessionalReportMetrics key={title} items={items} title={title} />
          ))}
        </div>
        <p className="mt-2 text-[8pt] text-muted-foreground">
          {dictionary.salesAfterDirectCostsHelp}
        </p>
        {!isDaily && (
          <p className="mt-1 text-[8pt] text-muted-foreground">
            {dictionary.paymentsAndExpensesHelp}
          </p>
        )}
        {capitalRecovery && (
          <p className="mt-1 text-[8pt] text-muted-foreground">{dictionary.capitalRecoveryHelp}</p>
        )}
        <p className="mt-1 text-[8pt] text-muted-foreground">{dictionary.moneyBalancesHelp}</p>
        {(report.warnings.missingCostLines > 0 ||
          (!isDaily && report.warnings.unconfirmedSalaryCount > 0)) && (
          <div className="mt-2 border border-black/30 p-2 text-[8pt]">
            {report.warnings.missingCostLines > 0 && (
              <p>
                {dictionary.profitEstimateWarning}.{' '}
                {dictionary.costCoverage.replace(
                  '{percent}',
                  new Intl.NumberFormat(displayLocale, { maximumFractionDigits: 1 }).format(
                    report.warnings.costCoverageBps / 100,
                  ),
                )}
              </p>
            )}
            {!isDaily && report.warnings.unconfirmedSalaryCount > 0 && (
              <p>
                {dictionary.unconfirmedSalaryCount.replace(
                  '{count}',
                  number(report.warnings.unconfirmedSalaryCount),
                )}
              </p>
            )}
          </div>
        )}
      </section>

      {report.summary.creditsMinor ? <div className="professional-report-section grid grid-cols-2 gap-2 text-sm">
        <p>{dictionary.invoiceCredit.beforeCredits} · {money(report.summary.grossSalesMinor + report.summary.creditsMinor)}</p>
        <p>{dictionary.invoiceCredit.credits} · {money(report.summary.creditsMinor)}</p>
      </div> : null}

      <ProfitBySource report={report} dictionary={dictionary} money={money} />
      <ReportSalesPayments print dictionary={dictionary} payments={salesPayments} money={money}
        excludesVat={report.market.taxMode === 'saudiVat'} />

      <section className="professional-report-section">
        <div className="mb-2 flex items-end justify-between gap-4">
          <h2 className="text-base font-bold">{dictionary.salesRegister}</h2>
          <p className="text-xs text-muted-foreground">
            {dictionary.invoiceCount.replace('{count}', number(report.summary.invoiceCount))}
          </p>
        </div>
        <table className="w-full border-collapse text-[8pt]">
          <thead>
            <tr className="border-y border-black bg-black/5 text-left">
              <th className="p-1.5">{dictionary.date}</th>
              <th className="p-1.5">{dictionary.invoiceNumber}</th>
              <th className="p-1.5">{dictionary.saleItems}</th>
              <th className="p-1.5">{dictionary.employee}</th>
              <th className="p-1.5">{dictionary.saleSource}</th>
              <th className="p-1.5 text-right">{dictionary.netSales}</th>
              {report.market.taxMode === 'saudiVat' && (
                <th className="p-1.5 text-right">{dictionary.vatCollected}</th>
              )}
              <th className="p-1.5 text-right">{dictionary.total}</th>
            </tr>
          </thead>
          <tbody>
            {report.sales.map((sale) => (
              <tr key={sale.invoiceId} className="professional-report-row border-b border-black/20">
                <td className="whitespace-nowrap p-1.5 align-top">
                  {formatMarketDateTime(sale.issuedAt, report.market, displayLocale)}
                </td>
                <td className="whitespace-nowrap p-1.5 align-top font-medium">
                  {sale.invoiceNumber}
                </td>
                <td className="p-1.5 align-top">
                  {sale.items.map((item, index) => {
                    const secondary = localizedName(
                      normalizedTranslations(undefined, {
                        ar: item.nameArabic,
                        bn: item.nameBangla,
                      }),
                      report.secondaryLanguage,
                    )
                    return (
                      <div key={`${sale.invoiceId}:${index}`}>
                        {item.nameEnglish}
                        {secondary ? ` / ${secondary}` : ''} ×{' '}
                        {formatQuantity(item.quantityMilliunits, displayLocale)} —{' '}
                        {money(item.totalMinor)}
                      </div>
                    )
                  })}
                </td>
                <td className="p-1.5 align-top">
                  {sale.employeeName || dictionary.unassignedEmployee}
                </td>
                <td className="p-1.5 align-top">
                  {sale.originalInvoiceId ? dictionary.invoiceCredit.title : sale.entrySource === 'paperBackfill'
                    ? dictionary.historicalPaperSale
                    : sale.salesChannel === 'serviceBoard'
                      ? dictionary.serviceBoard
                      : dictionary.checkout}
                </td>
                <td className="whitespace-nowrap p-1.5 text-right align-top tabular-nums">
                  {money(sale.netMinor)}
                </td>
                {report.market.taxMode === 'saudiVat' && (
                  <td className="whitespace-nowrap p-1.5 text-right align-top tabular-nums">
                    {money(sale.vatMinor)}
                  </td>
                )}
                <td className="whitespace-nowrap p-1.5 text-right align-top font-semibold tabular-nums">
                  {money(sale.totalMinor)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-black font-bold">
              <td
                className="p-1.5 text-right"
                colSpan={report.market.taxMode === 'saudiVat' ? 7 : 6}
              >
                {dictionary.total}
              </td>
              <td className="whitespace-nowrap p-1.5 text-right tabular-nums">
                {money(report.summary.grossSalesMinor)}
              </td>
            </tr>
          </tfoot>
        </table>
        {!report.sales.length && (
          <p className="border-b border-black/20 py-4 text-center text-sm">
            {dictionary.noReportData}
          </p>
        )}
      </section>

      <section className="professional-report-section">
        <h2 className="mb-2 text-base font-bold">{dictionary.employeePerformance}</h2>
        <table className="w-full border-collapse text-[8pt]">
          <thead>
            <tr className="border-y border-black bg-black/5 text-left">
              <th className="p-1.5">{dictionary.employee}</th>
              <th className="p-1.5 text-right">{dictionary.invoices}</th>
              <th className="p-1.5 text-right">{dictionary.salesGenerated}</th>
              <th className="p-1.5 text-right">{dictionary.directCosts}</th>
              <th className="p-1.5 text-right">{dictionary.commissionEarned}</th>
              {!isDaily && <th className="p-1.5 text-right">{dictionary.salaryConfirmed}</th>}
              <th className="p-1.5 text-right">
                {isDaily ? dictionary.salesContribution : dictionary.contribution}
              </th>
            </tr>
          </thead>
          <tbody>
            {report.employeeMetrics.map((metric) => (
              <tr
                key={metric.employeeId || 'unassigned'}
                className="professional-report-row border-b border-black/20"
              >
                <td className="p-1.5 font-medium">
                  {metric.employeeId ? metric.employeeName : dictionary.unassignedEmployee}
                </td>
                <td className="p-1.5 text-right tabular-nums">{number(metric.invoiceCount)}</td>
                <td className="p-1.5 text-right tabular-nums">{money(metric.salesMinor)}</td>
                <td className="p-1.5 text-right tabular-nums">{money(metric.directCostMinor)}</td>
                <td className="p-1.5 text-right tabular-nums">{money(metric.commissionMinor)}</td>
                {!isDaily && (
                  <td className="p-1.5 text-right tabular-nums">{money(metric.salaryMinor)}</td>
                )}
                <td className="p-1.5 text-right font-semibold tabular-nums">
                  {money(isDaily ? metric.salesContributionMinor : metric.contributionMinor)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="professional-report-section">
        <h2 className="mb-2 text-base font-bold">{dictionary.productProfitability}</h2>
        <table className="w-full border-collapse text-[8pt]">
          <thead>
            <tr className="border-y border-black bg-black/5 text-left">
              <th className="p-1.5">{dictionary.product}</th>
              <th className="p-1.5 text-right">{dictionary.quantity}</th>
              <th className="p-1.5 text-right">{dictionary.netSales}</th>
              <th className="p-1.5 text-right">{dictionary.directCosts}</th>
              <th className="p-1.5 text-right">{dictionary.commissionEarned}</th>
              <th className="p-1.5 text-right">{dictionary.contribution}</th>
            </tr>
          </thead>
          <tbody>
            {report.productMetrics.map((metric) => (
              <tr
                key={metric.productId || metric.nameEnglish}
                className="professional-report-row border-b border-black/20"
              >
                <td className="p-1.5 font-medium">{metric.nameEnglish}</td>
                <td className="p-1.5 text-right">
                  {formatQuantity(metric.quantityMilliunits, displayLocale)}
                </td>
                <td className="p-1.5 text-right tabular-nums">{money(metric.netRevenueMinor)}</td>
                <td className="p-1.5 text-right tabular-nums">{money(metric.directCostMinor)}</td>
                <td className="p-1.5 text-right tabular-nums">{money(metric.commissionMinor)}</td>
                <td className="p-1.5 text-right font-semibold tabular-nums">
                  {money(metric.contributionMinor)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {!isDaily && (
        <section className="professional-report-section">
          <h2 className="mb-2 text-base font-bold">{dictionary.expenseBreakdown}</h2>
          <table className="w-full border-collapse text-[8pt]">
            <thead>
              <tr className="border-y border-black bg-black/5 text-left">
                <th className="p-1.5">{dictionary.category}</th>
                <th className="p-1.5 text-right">{dictionary.fixedExpenses}</th>
                <th className="p-1.5 text-right">{dictionary.variableExpenses}</th>
                <th className="p-1.5 text-right">{dictionary.capitalExpenses}</th>
                <th className="p-1.5 text-right">{dictionary.total}</th>
              </tr>
            </thead>
            <tbody>
              {report.summary.recordExpenseMinor > 0 && <tr className="border-b border-black/20">
                <td className="p-1.5 font-medium">{dictionary.funding.recordExpense}</td>
                <td className="p-1.5 text-right">—</td>
                <td className="p-1.5 text-right tabular-nums">{money(report.summary.recordExpenseMinor)}</td>
                <td className="p-1.5 text-right">—</td>
                <td className="p-1.5 text-right font-semibold tabular-nums">{money(report.summary.recordExpenseMinor)}</td>
              </tr>}
              {report.expenseMetrics.map((metric) => (
                <tr key={metric.categoryName} className="border-b border-black/20">
                  <td className="p-1.5 font-medium">{metric.categoryName}</td>
                  <td className="p-1.5 text-right tabular-nums">{money(metric.fixedMinor)}</td>
                  <td className="p-1.5 text-right tabular-nums">{money(metric.variableMinor)}</td>
                  <td className="p-1.5 text-right tabular-nums">{money(metric.capitalMinor)}</td>
                  <td className="p-1.5 text-right font-semibold tabular-nums">
                    {money(metric.netMinor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

    </ProfessionalReportLayout>
  )
}
