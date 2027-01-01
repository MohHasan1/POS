'use client'

import { Pencil } from 'lucide-react'
import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { CashBalances } from '@/lib/cash'
import type { CashForTomorrowAllocation } from '@/lib/cash-for-tomorrow'
import { bankClosingFigures, cashClosingFigures } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import type { CashClosingReport } from '@/services/cash-closing'

import { CashCloseDayDialog } from './CashCloseDayDialog'
import { CashClosingReviewDetails } from './CashClosingReviewDetails'
import { CashClosingReviewDialog } from './CashClosingReviewDialog'
import { CashForTomorrowCard } from './CashForTomorrowCard'

export function CashClosingPanel({ report, balances, allocation, dictionary, market, money, date, pastDayLabel, onSaved }: {
  allocation: CashForTomorrowAllocation | null
  dictionary: Dictionary
  money: (amount: number) => string
  onSaved: () => void
  report: CashClosingReport
  balances?: CashBalances
  market: MarketProfile
  date: (value: string) => string
  pastDayLabel?: string
}) {
  const copy = dictionary.cashSummary
  const [dialog, setDialog] = useState<'close' | 'review' | null>(null)
  const { businessDate, closing, needsReview } = report
  const reviewBalances = needsReview?.expected ?? balances
  const reviewed = Boolean(closing?.review?.requestId)
  const showReview = reviewBalances && (needsReview || reviewed)
  const nextDayCash = closing?.nextDayCashMinor
  const expectedBalances = closing
    ? { cashMinor: closing.expectedCashMinor, bankMinor: closing.expectedBankMinor ?? 0 }
    : balances

  if (!expectedBalances) return null

  function saved() {
    setDialog(null)
    onSaved()
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">{copy.dailyClosing}</CardTitle>
            {!closing && <Badge variant="secondary">{copy.closingPending}</Badge>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {closing && <p className="text-sm text-muted-foreground">{copy.closingSavedAt.replace('{date}', date(closing.createdAt))}</p>}
            {reviewed && !needsReview && <Button variant="outline" onClick={() => setDialog('close')}>{copy.editOriginalClosing}</Button>}
            <Button size="xl" variant={closing ? 'outline' : 'success'} onClick={() => setDialog(showReview ? 'review' : 'close')}>
              {closing && <Pencil aria-hidden="true" />}
              {showReview ? copy.reviewClosing : closing ? copy.editClosing : copy.closeDay}
            </Button>
          </div>
        </CardHeader>
        {closing && market.taxMode === 'saudiVat' && <p className="px-4 text-sm text-muted-foreground">
          {closing.physicalCount ? dictionary.funding.cashHelp : dictionary.funding.legacyHelp}
        </p>}
        {closing && (showReview ? (
          <CardContent><CashClosingReviewDetails closing={closing} pending={needsReview} dictionary={dictionary} date={date} money={money} /></CardContent>
        ) : (
          <CardContent className="space-y-3">
            {([
              ['cash', cashClosingFigures(closing, copy)],
              ['bank', bankClosingFigures(closing, copy)],
            ] as const).map(([account, figures]) => figures.length > 0 && (
              <dl key={account} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {figures.map(({ label, value }) => (
                  <div key={label}>
                    <dt className="text-sm text-muted-foreground">{label}</dt>
                    <dd className="font-semibold tabular-nums">{money(value)}</dd>
                  </div>
                ))}
              </dl>
            ))}
            {closing.note && <p className="text-sm text-muted-foreground">{closing.note}</p>}
          </CardContent>
        ))}
        {dialog === 'close' && (
          <CashCloseDayDialog businessDate={businessDate} balances={expectedBalances} closing={closing} dictionary={dictionary} market={market}
            money={money} pastDayLabel={pastDayLabel} onClose={() => setDialog(null)} onSaved={saved} />
        )}
        {dialog === 'review' && closing && reviewBalances && (
          <CashClosingReviewDialog closing={closing} balances={reviewBalances} dictionary={dictionary} market={market}
            money={money} onClose={() => setDialog(null)} onSaved={saved} />
        )}
      </Card>
      {(!closing || nextDayCash != null) && (
        <CashForTomorrowCard amount={nextDayCash} allocation={allocation} needsReview={Boolean(needsReview)} dictionary={dictionary} money={money} />
      )}
    </>
  )
}
