import { ExternalLink, X } from 'lucide-react'
import Link from 'next/link'

import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { dateInputToISOString, formatMarketDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { getSavingsPace, type GoalView } from '@/lib/savings-goals'

export type GoalAction = 'adjust' | 'edit' | 'history' | 'close'

export function SavingsGoalCard({ view, dictionary, market, locale, today, onAction }: {
  view: GoalView
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  today: string
  onAction: (action: GoalAction) => void
}) {
  const copy = dictionary.savingsGoals
  const { goal, status } = view
  const past = status === 'closed' || status === 'paid' || status === 'unavailable'
  const money = (amount: number) => formatMoney(amount, market, locale)
  const date = (value: string) => formatMarketDate(dateInputToISOString(value, market), market, locale)
  const canAdjust = !past && (view.savedMinor > 0 || status !== 'upcoming')
  const hasPartialTarget = goal.sourceKind !== 'custom' && goal.targetMinor != null
  const partialPaid = hasPartialTarget && status === 'paid' && view.sourceBalanceMinor > 0
  const extra = view.suggestedMinor - view.dailyTargetMinor
  const { dailyNeededMinor, daysAtSuggestedRate } = getSavingsPace(view, today)
  const days = daysAtSuggestedRate === null ? copy.noDaysEstimate
    : (daysAtSuggestedRate === 1 ? copy.estimatedDay : copy.estimatedDays)
        .replace('{days}', new Intl.NumberFormat(locale).format(daysAtSuggestedRate))
  const metrics = [
    { label: goal.sourceKind === 'custom' ? copy.target : copy.linkedAmount, value: money(view.owedMinor), estimated: view.estimated },
    { label: copy.reserved, value: money(view.savedMinor) },
    { label: copy.needed, value: money(view.stillNeededMinor) },
    { label: status === 'overdue' ? copy.neededNow : copy.dailyToDeadline, value: money(dailyNeededMinor) },
    { label: copy.suggested, value: money(view.suggestedMinor), primary: true },
    { label: copy.daysAtSuggestedRate, value: days },
  ]
  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="min-w-0 wrap-anywhere">{goal.name}</CardTitle>
          <div className="flex max-w-[65%] shrink-0 items-center gap-2">
            <Badge variant={status === 'overdue' || status === 'unavailable' ? 'outline' : 'secondary'}
              className={status === 'overdue' ? 'border-0 bg-warning-muted text-warning-text'
                : status === 'funded' || status === 'paid' ? 'bg-success-muted text-success-text' : ''}>
              {partialPaid ? copy.plannedAmountPaid : copy.statuses[status]}
            </Badge>
            {status !== 'closed' && <Button type="button" variant="destructive-subtle" size="icon-sm"
              aria-label={copy.closeGoal} title={copy.closeGoal} onClick={() => onAction('close')}>
              <X aria-hidden="true" className="size-3.5" />
            </Button>}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          {copy.sourceKinds[goal.sourceKind]} · {copy.startsOn} {date(goal.startsOn)} · {copy.dueOn} {date(goal.dueOn)}
        </p>
        {hasPartialTarget && view.sourceBalanceMinor > 0 && <p className="text-xs text-muted-foreground">
          {copy.sourceBalance} <span className="font-medium tabular-nums">{money(view.sourceBalanceMinor)}</span>
        </p>}
      </CardHeader>
      <CardContent className="space-y-3">
        {!past && <dl className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          {metrics.map(({ label, value, primary, estimated }) => <div key={label}
            className={primary ? 'rounded-lg bg-success-muted p-2.5 text-success-text' : 'rounded-lg bg-muted/65 p-2.5'}>
            <dt className="text-xs">{label}{estimated && <span> · {copy.estimate}</span>}</dt>
            <dd className="mt-1 font-semibold wrap-anywhere tabular-nums">{value}</dd>
            {primary && extra > 0 && <dd className="mt-1 text-xs wrap-anywhere">
              {copy.includesExtra.replace('{amount}', money(extra))}
            </dd>}
          </div>)}
        </dl>}
        <div className="flex flex-wrap items-center gap-2">
          {canAdjust && <Button size="lg" variant="success" onClick={() => onAction('adjust')}>
            {status === 'funded' || status === 'upcoming' ? copy.releaseAction : copy.saveAction}
          </Button>}
          <Button variant="outline" onClick={() => onAction('history')}>{copy.history}</Button>
          {!past && <Button variant="ghost" onClick={() => onAction('edit')}>{dictionary.edit}</Button>}
          {view.sourceHref && <Link href={view.sourceHref} target="_blank" rel="noopener noreferrer"
            aria-label={copy.openSourceInNewTab} className={buttonVariants({ variant: 'outline', className: 'ml-auto' })}>
            {copy.openSource}<ExternalLink aria-hidden="true" />
          </Link>}
        </div>
      </CardContent>
    </Card>
  )
}
