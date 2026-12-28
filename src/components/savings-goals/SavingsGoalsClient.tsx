'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'

import { closeSavingsGoalAction } from '@/actions/savings-goals'
import { MoneyPageHeading } from '@/components/money/MoneyPageHeading'
import { Button } from '@/components/ui/button'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { Dialog } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { dateInputToISOString, formatMarketDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import { formatMoney } from '@/lib/money'
import type { GoalView, SavingsDashboard } from '@/lib/savings-goals'

import { SavingsAdjustmentDialog } from './SavingsAdjustmentDialog'
import { SavingsGoalCard, type GoalAction } from './SavingsGoalCard'
import { SavingsGoalDialog } from './SavingsGoalDialog'
import { SavingsHistoryDialog } from './SavingsHistoryDialog'

type GoalDialog = { type: 'new' } | { type: GoalAction; view: GoalView }

export function SavingsGoalsClient({ dashboard, dictionary, locale }: {
  dashboard: SavingsDashboard
  dictionary: Dictionary
  locale: string
}) {
  const { market, today, funds } = dashboard
  const copy = dictionary.savingsGoals
  const router = useRouter()
  const [dialog, setDialog] = useState<GoalDialog | null>(null)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const money = (amount: number) => formatMoney(amount, market, locale)
  const leftAfterSuggestions = funds.leftTodayMinor - dashboard.goals.reduce((sum, view) => sum + view.suggestedMinor, 0)
  const past = (view: GoalView) => view.status === 'paid' || view.status === 'closed' || view.status === 'unavailable'

  useEffect(() => {
    if (dialog) return
    const refreshOnFocus = () => router.refresh()
    window.addEventListener('focus', refreshOnFocus)
    return () => window.removeEventListener('focus', refreshOnFocus)
  }, [dialog, router])

  function dismiss() {
    setDialog(null)
    setError('')
    router.refresh()
  }
  function closeGoal(id: string) {
    setError('')
    startTransition(async () => {
      try {
        const result = await closeSavingsGoalAction(id)
        if (result.ok) {
          notifySuccess(dictionary, 'goalClosed')
          dismiss()
        } else setError(copy.errors[result.error])
      } catch {
        setError(copy.errors.unavailable)
      }
    })
  }

  const totals = [
    { label: copy.salesReceipts, amount: funds.salesReceiptsMinor },
    { label: copy.payments, amount: funds.paidOutMinor },
    { label: copy.reservedToday, amount: funds.reservedTodayMinor },
    { label: copy.available, amount: funds.leftTodayMinor, primary: true },
  ]
  const sections = [
    { value: 'active', title: copy.activeGoals, items: dashboard.goals.filter((view) => !past(view)) },
    { value: 'past', title: copy.pastGoals, items: dashboard.goals.filter(past) },
  ]
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <MoneyPageHeading dictionary={dictionary} title={copy.title} description={copy.description}
        actions={<Button variant="add" size="lg" onClick={() => setDialog({ type: 'new' })}>{copy.addGoal}</Button>} />
      <section className="space-y-2" aria-label={copy.available}>
        <p className="text-sm font-medium">{formatMarketDate(dateInputToISOString(today, market), market, locale)}</p>
        <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {totals.map(({ label, amount, primary }) => <div key={label} className={primary
            ? 'rounded-lg bg-success-muted p-3 text-success-text'
            : 'rounded-lg bg-card p-3'}>
            <dt className="text-xs font-medium">{label}</dt>
            <dd className="mt-1 text-lg font-semibold wrap-anywhere tabular-nums">{money(amount)}</dd>
            {primary && leftAfterSuggestions > 0 && <dd className="mt-1 text-xs wrap-anywhere">
              {copy.leftAfterSuggestions} <span className="tabular-nums">{money(leftAfterSuggestions)}</span>
            </dd>}
          </div>)}
        </dl>
      </section>
      <Tabs defaultValue="active">
        <TabsList>
          {sections.map(({ value, title }) => <TabsTrigger key={value} value={value}>{title}</TabsTrigger>)}
        </TabsList>
        {sections.map(({ value, title, items }) => <TabsContent key={value} value={value} className="mt-3 space-y-3">
          <GoalList key={value} items={items} empty={value === 'active' ? copy.empty : copy.noHistory} title={title}
            dictionary={dictionary} market={market} locale={locale} today={today} onAction={setDialog} />
        </TabsContent>)}
      </Tabs>
      {dialog?.type === 'new' && <SavingsGoalDialog dictionary={dictionary} market={market} locale={locale} today={today} onClose={dismiss} />}
      {dialog?.type === 'edit' && <SavingsGoalDialog goal={dialog.view} dictionary={dictionary} market={market}
        locale={locale} today={today} onClose={dismiss} />}
      {dialog?.type === 'adjust' && <SavingsAdjustmentDialog view={dialog.view} dashboard={dashboard} dictionary={dictionary}
        locale={locale} onClose={dismiss} />}
      {dialog?.type === 'history' && <SavingsHistoryDialog view={dialog.view} dictionary={dictionary} market={market}
        locale={locale} onClose={dismiss} />}
      {dialog?.type === 'close' && <Dialog open onOpenChange={(open) => { if (!open && !pending) dismiss() }}>
        <ConfirmationDialog title={copy.closeGoal} description={copy.closeHelp} cancelLabel={dictionary.cancel}
          confirmLabel={pending ? dictionary.saving : copy.closeGoal} confirmDisabled={pending} destructive
          onConfirm={() => closeGoal(dialog.view.goal.id)}>
          <p className="text-sm font-medium wrap-anywhere">{dialog.view.goal.name}</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </ConfirmationDialog>
      </Dialog>}
    </div>
  )
}

function GoalList({ items, empty, title, dictionary, market, locale, today, onAction }: {
  items: GoalView[]
  empty: string
  title: string
  dictionary: Dictionary
  market: SavingsDashboard['market']
  locale: string
  today: string
  onAction: (dialog: GoalDialog) => void
}) {
  const [count, setCount] = useState(12)
  if (!items.length) return <p className="rounded-lg bg-card p-4 text-sm text-muted-foreground">{empty}</p>
  return (
    <section className="space-y-3" aria-label={title}>
      {items.slice(0, count).map((view) => <SavingsGoalCard key={view.goal.id} view={view} dictionary={dictionary}
        market={market} locale={locale} today={today} onAction={(type) => onAction({ type, view })} />)}
      {count < items.length && <Button variant="outline" onClick={() => setCount(count + 12)}>{dictionary.savingsGoals.loadMore}</Button>}
    </section>
  )
}
