'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { ProfitBySource } from '@/components/reports/ProfitBySource'
import { ReportSalesPayments } from '@/components/reports/ReportSalesPayments'
import { Button } from '@/components/ui/button'
import { SettingsSection } from '@/components/ui/settings-section'
import type { BusinessReportFilter, BusinessReportSummary, BusinessReportWarnings } from '@/lib/business-report-types'
import { dateInputToISOString, formatMarketDate, formatMarketDateTime } from '@/lib/calendar'
import { summarizeSalesPayments } from '@/lib/cash'
import { cashBalanceSectionTotals, cashForTomorrowAllocation, cashSummaryFigures, combinedAmount, openingBalanceRows } from '@/lib/cash-summary-view'
import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale, type MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { CashReport } from '@/services/cash-report'
import type { CashSaleReview } from '@/services/cash-sale-review'
import type { CashClosingReport } from '@/services/cash-closing'

import type { FundingReview } from '@/services/funding-review'
import { FundingReviewList } from './FundingReviewList'
import { FinancialOverview } from './FinancialOverview'
import { CashBalanceBreakdown, CashBalanceEquations } from './CashBalanceBreakdown'
import { CashClosingPanel } from './CashClosingPanel'
import { CashDrawerSummary } from './CashDrawerSummary'
import { CashEveningCarryover } from './CashEveningCarryover'
import { CashForTomorrowCard } from './CashForTomorrowCard'
import { CashMovementDialog } from './CashMovementDialog'
import { CashMovementHistory } from './CashMovementHistory'
import { CashOpeningDialog } from './CashOpeningDialog'
import { CashOwnerWithdrawals } from './CashOwnerWithdrawals'
import { CashSaleReviewDialog } from './CashSaleReviewDialog'
import { CashShiftNavigation } from './CashShiftNavigation'
import { CashShiftSummaries } from './CashShiftSummaries'
import { MetricCards, SubtractionCards } from './CashSummaryCards'
import { CashSummaryFilters } from './CashSummaryFilters'

export function CashSummaryClient({ cash, closing, dictionary, filter, locale, market, review, summary, today, warnings, fundingReview, profitBySource }: {
  cash: CashReport
  profitBySource?: import('@/lib/profit-by-source').ProfitBySource
  fundingReview: FundingReview
  closing: CashClosingReport | null
  dictionary: Dictionary
  filter: BusinessReportFilter
  locale: Locale
  market: MarketProfile
  review: CashSaleReview | null
  summary?: BusinessReportSummary
  today: string
  warnings?: BusinessReportWarnings
}) {
  const copy = dictionary.cashSummary
  const router = useRouter()
  const [dialog, setDialog] = useState<'opening' | 'movement' | null>(null)
  const [reviewMode, setReviewMode] = useState<keyof CashSaleReview | null>(null)
  const [refreshing, refresh] = useTransition()
  const moneyLocale = marketLocale(market, locale)
  const money = (value: number) => formatMoney(value, market, moneyLocale)
  const date = (value: string) => formatMarketDateTime(value, market, moneyLocale)
  const dayLabel = (value: string) => formatMarketDate(dateInputToISOString(value, market), market, moneyLocale)
  const saudiVat = market.taxMode === 'saudiVat'
  const { balances, shiftSummaries, view } = cash
  const isTotal = view.shift === 'total'
  const isEvening = view.shift === 'evening'
  const nextDayCash = closing?.closing?.nextDayCashMinor
  const allocation = cashForTomorrowAllocation(cash, nextDayCash, Boolean(closing?.needsReview))
  const { total: businessBalance, label: balanceLabel } = cashBalanceSectionTotals(cash, allocation)
  const movementDate = view.day ?? today
  const canReconcile = Boolean(cash.startedAt) && movementDate === today && (view.shift !== 'morning' || !view.handoverAt)
  const openingBalances = isEvening ? [] : openingBalanceRows(cash, dictionary, allocation)
  const figures = summary && cashSummaryFigures(cash, summary, filter.period, dictionary, market)

  const unclassified = review?.legacy.reduce((sum, invoice) => sum + invoice.totalMinor, 0) ?? 0
  return (
    <div className="space-y-6">
      <CashSummaryFilters filter={filter} day={view.day} today={today} shift={view.shift} dictionary={dictionary}
        dayLabel={view.day ? dayLabel(view.day) : ''} onEditOpening={() => setDialog('opening')} />

      <CashShiftNavigation view={view} filter={filter} dictionary={dictionary} formatDate={date} />

      <FinancialOverview cash={cash} dictionary={dictionary} money={money} withVat={saudiVat}
        profit={figures?.profit.at(-1)?.value} />
      {summary && profitBySource && <ProfitBySource report={{ summary, filter, profitBySource }} dictionary={dictionary} money={money} />}
      <FundingReviewList entries={fundingReview} dictionary={dictionary} money={money} date={date} onSaved={() => router.refresh()} />
      {cash.singleDay
        ? <CashDrawerSummary report={cash} allocation={allocation} nextDayCash={nextDayCash}
            dictionary={dictionary} money={money} excludeVat={saudiVat} />
        : <ReportSalesPayments payments={summarizeSalesPayments(cash.activity.breakdown)} dictionary={dictionary}
            money={money} excludesVat={saudiVat} moneyAdded={cash.activity.moneyAdded} />}

      {isTotal && view.available && shiftSummaries && (
        <CashShiftSummaries {...shiftSummaries} allocation={allocation} isToday={view.day === today} dictionary={dictionary} money={money} />
      )}

      {figures && (
        <>
          <section className="space-y-3">
            <h2 className="font-semibold">{copy.sales}</h2>
            <MetricCards values={figures.sales} money={money} columns={saudiVat ? 'sm:grid-cols-3 lg:grid-cols-5' : 'sm:grid-cols-2 lg:grid-cols-4'} />
            <MetricCards values={figures.productCosts} money={money} columns="sm:grid-cols-2" />
          </section>

          <section className="space-y-3">
            <h2 className="font-semibold">{dictionary.funding.cashOnly}</h2>
            <MetricCards money={money} columns="sm:grid-cols-2 lg:grid-cols-4" values={figures.payments} />
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
              <span>{copy.salesAfterPayments}</span>
              <strong className="tabular-nums">{money(figures.salesAfterPayments)}</strong>
            </div>
          </section>
        </>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">{cash.singleDay ? copy.balances : copy.periodActivity}</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={refreshing} onClick={() => refresh(() => router.refresh())}>{copy.refresh}</Button>
            <Button size="xl" variant="add" onClick={() => setDialog('movement')}>{copy.movement}</Button>
          </div>
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span>{copy[balanceLabel]}</span>
          <strong className="tabular-nums">{money(combinedAmount(businessBalance) ?? 0)}</strong>
        </p>
        <CashBalanceEquations cash={cash} allocation={allocation} dictionary={dictionary} money={money} />
        {!cash.singleDay && <p className="text-sm text-muted-foreground">{copy.periodNetActivityHelp}</p>}
        {cash.singleDay && !isEvening && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">{copy.openingBalances}</h3>
            {openingBalances.length > 0
              ? openingBalances.map(({ key, values, formula }) => <SubtractionCards key={key} values={values} money={money} formula={formula} />)
              : <p className="text-sm text-muted-foreground">{cash.startedAt ? copy.notTracked : copy.startPrompt}</p>}
          </section>
        )}
        {review && (review.legacy.length > 0 || review.pending.length > 0) && (
          <div className="flex flex-wrap items-center gap-3">
            {review.legacy.length > 0 && (
              <>
                <p className="text-sm font-medium">{copy.needsReview} · {money(unclassified)}</p>
                <Button variant="outline" size="sm" onClick={() => setReviewMode('legacy')}>{copy.reviewToday} ({review.legacy.length})</Button>
              </>
            )}
            {review.pending.length > 0 && (
              <Button variant="outline" size="sm" onClick={() => setReviewMode('pending')}>{copy.pendingReceipts} ({review.pending.length})</Button>
            )}
          </div>
        )}
        <CashBalanceBreakdown cash={cash} allocation={allocation} dictionary={dictionary} money={money} />
      </section>

      {isEvening && <CashEveningCarryover cash={cash} allocation={allocation} dictionary={dictionary} money={money} />}
      {isEvening && nextDayCash != null && (
        <CashForTomorrowCard amount={nextDayCash} allocation={allocation} needsReview={Boolean(closing?.needsReview)} dictionary={dictionary} money={money} />
      )}

      <CashOwnerWithdrawals cash={cash} dictionary={dictionary} money={money} />

      {isTotal && closing && (
        <CashClosingPanel report={closing} allocation={allocation} dictionary={dictionary} market={market} money={money} date={date}
          pastDayLabel={closing.businessDate < today ? dayLabel(closing.businessDate) : undefined}
          balances={closing.closing?.physicalCount ? cash.physical?.closing : balances?.closing}
          onSaved={() => router.refresh()} />
      )}

      {figures && (
        <section className="space-y-3">
          <h2 className="font-semibold">{copy.profit}</h2>
          <SubtractionCards values={figures.profitAfterProductCosts} money={money} formula={copy.productCostFormula} />
          <SubtractionCards values={figures.profit} money={money} formula={copy.profitFormula} />
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
            <span>{dictionary.totalExpenses}</span>
            <strong className="tabular-nums">{money(figures.totalProfitExpenses)}</strong>
          </div>
          {figures.profitNote && <p className="text-sm text-muted-foreground">{figures.profitNote}</p>}
          {figures.profitExpenses.length > 0 && (
            <SettingsSection title={dictionary.expenseBreakdown}>
              <dl className="space-y-2 text-sm">
                {figures.profitExpenses.map(({ label, value }) => (
                  <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <dt>{label}</dt>
                    <dd className="font-medium tabular-nums">{money(value)}</dd>
                  </div>
                ))}
              </dl>
            </SettingsSection>
          )}
          {warnings && warnings.missingCostLines > 0 && <p className="text-sm text-muted-foreground">{copy.costWarning}</p>}
        </section>
      )}

      <CashMovementHistory cash={cash} filter={filter} dictionary={dictionary} moneyLocale={moneyLocale}
        date={date} money={money} onSaved={() => router.refresh()} />

      {dialog === 'opening' && <CashOpeningDialog date={cash.openingEditor.date} today={today} balances={cash.openingEditor.balances} dictionary={dictionary} market={market}
        onClose={() => setDialog(null)} onSaved={() => { setDialog(null); router.refresh() }} />}
      {dialog === 'movement' && <CashMovementDialog canReconcile={canReconcile} dictionary={dictionary} market={market} money={money} today={today}
        defaultDate={movementDate} shift={view.shift === 'total' ? undefined : view.shift}
        onClose={() => setDialog(null)} onSaved={() => { setDialog(null); router.refresh() }} />}
      {review && reviewMode && <CashSaleReviewDialog dictionary={dictionary} locale={locale} market={market} today={today}
        mode={reviewMode} sales={review[reviewMode]} onClose={() => setReviewMode(null)} onSave={() => router.refresh()} />}
    </div>
  )
}
