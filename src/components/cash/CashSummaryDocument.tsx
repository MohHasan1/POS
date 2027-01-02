import Link from 'next/link'
import { ProfessionalReportLayout, ProfessionalReportMetrics } from '@/components/reports/ProfessionalReportLayout'
import { ProfitBySource } from '@/components/reports/ProfitBySource'
import { ReportSalesPayments } from '@/components/reports/ReportSalesPayments'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { BusinessReport } from '@/lib/business-report-types'
import { formatMarketDate, formatMarketDateTime, todayDateInput } from '@/lib/calendar'
import { FinancialOverview } from './FinancialOverview'
import { summarizeSalesPayments } from '@/lib/cash'
import type { CashClosingReview } from '@/lib/cash-closing-review'
import { bankClosingFigures, cashBalanceRows, cashClosingFigures, cashDrawerFigures, cashForTomorrowAllocation, cashReportPeriodLabels, cashShiftLabel, cashSummaryFigures, combinedAmount, eveningCashCarryoverFigures, eveningCashResultFigures, openingBalanceRows, ownerWithdrawalSections } from '@/lib/cash-summary-view'
import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { CashClosingReport } from '@/services/cash-closing'
import { CashMovementDetails, cashMovementTitle } from './CashMovementDetails'
import type { CashReport } from '@/services/cash-report'

import { CashClosingReviewDetails } from './CashClosingReviewDetails'
import { CashForTomorrowBreakdown } from './CashForTomorrowCard'
import { CashShiftSummaries } from './CashShiftSummaries'

export function CashSummaryDocument({ cash, closing, closingReview = null, dictionary, locale, report }: {
  cash: CashReport
  closing: CashClosingReport['closing']
  closingReview?: CashClosingReview | null
  dictionary: Dictionary
  locale: Locale
  report: BusinessReport
}) {
  const copy = dictionary.cashSummary
  const bankClosing = closing ? bankClosingFigures(closing, copy) : []
  const { market, filter, range, summary } = report
  const displayLocale = marketLocale(market, locale)
  const money = (value: number | null) => value === null ? '—' : formatMoney(value, market, displayLocale)
  const date = (value: string) => formatMarketDateTime(value, market, displayLocale)
  const metricValues = (figures: ReadonlyArray<{ label: string; value: number | null }>) =>
    figures.map(({ label, value }) => [label, money(value)] as const)
  const rangeStart = range.start && formatMarketDate(range.start, market, displayLocale)
  const rangeEnd = range.end && formatMarketDate(new Date(Date.parse(range.end) - 1), market, displayLocale)
  const rangeLabel = rangeStart && rangeEnd && rangeStart !== rangeEnd
    ? `${rangeStart} – ${rangeEnd}` : rangeStart || dictionary.allTime
  const { sales, productCosts, payments, salesAfterPayments, profitAfterProductCosts,
    profit, totalProfitExpenses, profitExpenses, profitNote } = cashSummaryFigures(cash, summary, filter.period, dictionary, market)
  const { activity, shiftSummaries, view } = cash
  const isTotal = view.shift === 'total'
  const isEvening = view.shift === 'evening'
  const allocation = cashForTomorrowAllocation(cash, closing?.nextDayCashMinor, Boolean(closingReview))
  const openingBalances = isEvening ? [] : openingBalanceRows(cash, dictionary, allocation)
  const drawer = cash.singleDay ? cashDrawerFigures(cash, copy, allocation, closing?.nextDayCashMinor) : null
  const eveningResults = isEvening ? eveningCashResultFigures(cash, copy, allocation) : null
  const eveningCarryover = isEvening ? eveningCashCarryoverFigures(cash, copy, allocation) : []
  const excludesVat = market.taxMode === 'saudiVat'

  return (
    <ProfessionalReportLayout dictionary={dictionary} displayLocale={displayLocale} report={report}
      title={dictionary.cashSummaryTitle} periodLabel={cashReportPeriodLabels(dictionary)[filter.period]} rangeLabel={rangeLabel}
      headerDetail={view.available ? cashShiftLabel(view.shift, dictionary) : undefined}>
      <section className="professional-report-section space-y-3">
        <h2 className="text-base font-bold">{dictionary.reportSummary}</h2>
        <FinancialOverview cash={cash} dictionary={dictionary} money={money} withVat={excludesVat}
          profit={isTotal ? profit.at(-1)?.value : undefined} print />
        {isTotal && <ProfitBySource report={report} dictionary={dictionary} money={money} />}
        {drawer ? (
          <>
            {drawer.cashOpening && <ProfessionalReportMetrics title={copy.cashCarryover} columns={2} items={metricValues(drawer.cashOpening)} />}
            <ProfessionalReportMetrics title={dictionary.payrollCash} columns={drawer.cash.length} items={metricValues(drawer.cash)} />
            {eveningResults && <ProfessionalReportMetrics title={copy.eveningTotal} columns={3} items={metricValues(eveningResults)} />}
            <ProfessionalReportMetrics title={dictionary.payrollBank} columns={drawer.bank.length} items={metricValues(drawer.bank)} />
            {excludesVat && <p className="text-[8pt] text-muted-foreground">{copy.drawerVatHelp}</p>}
          </>
        ) : (
          <ReportSalesPayments payments={summarizeSalesPayments(activity.breakdown)} dictionary={dictionary}
            money={money} excludesVat={excludesVat} moneyAdded={activity.moneyAdded} />
        )}
        {isTotal && (
          <>
            <ProfessionalReportMetrics title={copy.sales} items={metricValues([...sales, ...productCosts])} />
            <ProfessionalReportMetrics title={dictionary.funding.cashOnly} items={metricValues([
              ...payments, { label: copy.salesAfterPayments, value: salesAfterPayments },
            ])} />
            <ProfessionalReportMetrics title={copy.profit} items={metricValues([...profitAfterProductCosts, ...profit.slice(1)])} />
            <p className="text-[8pt] text-muted-foreground">
              <strong>{dictionary.totalExpenses} {money(totalProfitExpenses)}</strong>
              {profitExpenses.map(({ label, value }) => ` · ${label} ${money(value)}`)}
            </p>
            {profitNote && <p className="text-[8pt] text-muted-foreground">{profitNote}</p>}
            {report.warnings.missingCostLines > 0 && <p className="text-[8pt] text-muted-foreground">{copy.costWarning}</p>}
          </>
        )}
      </section>

      {isTotal && view.available && shiftSummaries && (
        <section className="professional-report-section space-y-3">
          <h2 className="text-base font-bold">{copy.shiftSummary}</h2>
          <CashShiftSummaries {...shiftSummaries} allocation={allocation} dictionary={dictionary}
            isToday={view.day === todayDateInput(market, new Date(report.generatedAt))} money={money} />
        </section>
      )}

      <section className="professional-report-section">
        <h2 className="mb-2 text-base font-bold">{cash.singleDay ? copy.balances : copy.periodActivity}</h2>
        {!cash.singleDay && <p className="mb-2 text-xs text-muted-foreground">{copy.periodNetActivityHelp}</p>}
        {cash.singleDay && activity.includesBeforeOpening && <p className="mb-2 text-xs text-muted-foreground">{copy.balanceStartsAtCount}</p>}
        {cash.singleDay && !isEvening && <div className="mb-3 space-y-2">
          {openingBalances.length > 0
            ? openingBalances.map(({ key, title, values, formula }) => (
                <div key={key} className="report-avoid-break">
                  <ProfessionalReportMetrics title={title} items={metricValues(values)} />
                  <p className="mt-1 text-[8pt] text-muted-foreground">{formula}</p>
                </div>
              ))
            : <p className="text-xs text-muted-foreground">{cash.startedAt ? copy.notTracked : copy.startPrompt}</p>}
        </div>}
        <Table className="w-full border-collapse text-[8pt]" aria-label={copy.balanceBreakdown}>
          <TableHeader>
            <TableRow className="border-y border-black bg-black/5 text-left">
              <TableHead className="h-auto p-1.5">{copy.balanceCalculation}</TableHead>
              <TableHead className="h-auto p-1.5 text-right">{copy.hand}</TableHead>
              <TableHead className="h-auto p-1.5 text-right">{dictionary.payrollBank}</TableHead>
              <TableHead className="h-auto p-1.5 text-right">{dictionary.total}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cashBalanceRows(cash, copy, allocation).map(({ label, amounts, total }) => (
              <TableRow key={label} className={`professional-report-row border-b border-black/20${total ? ' bg-black/5 font-semibold' : ''}`}>
                <TableHead scope="row" className="h-auto p-1.5 text-left whitespace-normal font-medium">{label}</TableHead>
                <TableCell className="p-1.5 text-right tabular-nums">{money(amounts.cashMinor)}</TableCell>
                <TableCell className="p-1.5 text-right tabular-nums">{money(amounts.bankMinor)}</TableCell>
                <TableCell className="p-1.5 text-right tabular-nums">{money(combinedAmount(amounts))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      {eveningCarryover.length > 0 && (
        <section className="professional-report-section">
          <ProfessionalReportMetrics title={copy.morningAndEvening} columns={3} items={metricValues(eveningCarryover)} />
        </section>
      )}

      {ownerWithdrawalSections(cash, copy).map(({ title, includesMorning, values }) => (
        <section key={title} className="professional-report-section report-avoid-break">
          <ProfessionalReportMetrics title={title} items={metricValues(values)} />
          {includesMorning && <p className="mt-1 text-[8pt] text-muted-foreground">{copy.includesMorningWithdrawals}</p>}
        </section>
      ))}

      {closing && isTotal && (
        <section className="professional-report-section report-avoid-break">
          <h2 className="mb-2 text-base font-bold">{copy.dailyClosing}</h2>
          {excludesVat && <p className="text-xs">{closing.physicalCount ? dictionary.funding.legacyHelp : dictionary.funding.cashHelp}</p>}
          {closingReview || closing.review?.confirmedAt ? (
            <>
              <p className="mb-2 text-xs text-muted-foreground">{copy.closingSavedAt.replace('{date}', date(closing.createdAt))}</p>
              <CashClosingReviewDetails closing={closing} pending={closingReview} dictionary={dictionary} date={date} money={money} />
            </>
          ) : (
            <>
              <ProfessionalReportMetrics title={copy.closingSavedAt.replace('{date}', date(closing.createdAt))}
                items={metricValues(cashClosingFigures(closing, copy))} />
              {bankClosing.length > 0 && <ProfessionalReportMetrics title={dictionary.payrollBank} items={metricValues(bankClosing)} />}
              {closing.note && <p className="mt-2 text-xs wrap-anywhere text-muted-foreground">{closing.note}</p>}
            </>
          )}
        </section>
      )}

      {closing?.nextDayCashMinor != null && view.shift !== 'morning' && (
        <section className="professional-report-section report-avoid-break">
          <ProfessionalReportMetrics title={copy.cashForTomorrow} items={[[copy.openingCash, money(closing.nextDayCashMinor)]]} />
          {closingReview && <p className="mt-1 text-xs text-muted-foreground">{copy.reviewCarryHelp}</p>}
          {allocation && <CashForTomorrowBreakdown allocation={allocation} dictionary={dictionary} money={money} />}
        </section>
      )}

      <section className="professional-report-section">
        <h2 className="mb-2 text-base font-bold">{copy.history}</h2>
        {activity.history.length > 0 ? (
          <Table className="w-full border-collapse text-[8pt]">
            <TableHeader>
              <TableRow className="border-y border-black bg-black/5 text-left">
                <TableHead className="h-auto p-1.5">{dictionary.date}</TableHead>
                <TableHead className="h-auto p-1.5">{copy.kind}</TableHead>
                {cash.view.handoverAt && <TableHead className="h-auto p-1.5">{copy.cashShift}</TableHead>}
                <TableHead className="h-auto p-1.5">{dictionary.note}</TableHead>
                <TableHead className="h-auto p-1.5 text-right">{copy.hand}</TableHead>
                <TableHead className="h-auto p-1.5 text-right">{dictionary.payrollBank}</TableHead>
                <TableHead className="h-auto p-1.5 text-right">{dictionary.funding.outside}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activity.history.map((movement) => (
                <TableRow key={movement.id} className="professional-report-row border-b border-black/20">
                  <TableCell className="p-1.5 whitespace-nowrap">{date(movement.effectiveAt)}</TableCell>
                  <TableCell className="p-1.5 font-medium">{cashMovementTitle(movement, dictionary)}</TableCell>
                  {movement.shift && <TableCell className="p-1.5">{movement.shift === 'morning' ? copy.shiftMorning : copy.shiftEvening}</TableCell>}
                  <TableCell className="p-1.5 wrap-anywhere whitespace-normal">
                    <CashMovementDetails row={movement} dictionary={dictionary} money={money} />
                    {movement.creditNoteId ? <Link href={`/credit-notes/${movement.creditNoteId}`}>{movement.note}</Link> : movement.note}
                  </TableCell>
                  <TableCell className="p-1.5 text-right tabular-nums">{money(movement.cashMinor || null)}</TableCell>
                  <TableCell className="p-1.5 text-right tabular-nums">{money(movement.bankMinor || null)}</TableCell>
                  <TableCell className="p-1.5 text-right tabular-nums">{money(movement.outsideMinor || null)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <p className="text-xs text-muted-foreground">{copy.noHistory}</p>}
      </section>
    </ProfessionalReportLayout>
  )
}
