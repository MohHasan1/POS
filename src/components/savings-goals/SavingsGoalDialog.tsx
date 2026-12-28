'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { useCallback, useRef, useState, useTransition, type FormEvent } from 'react'

import { createSavingsGoalAction, editSavingsGoalAction } from '@/actions/savings-goals'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { shiftCalendarDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'
import type { GoalSourceKind, GoalView } from '@/lib/savings-goals'
import type { CreateSavingsGoalInput } from '@/services/savings-goals'

import { GoalImportFields, type ImportSelection } from './GoalImportFields'

export function SavingsGoalDialog({ goal, today, dictionary, market, locale, onClose }: {
  goal?: GoalView
  today: string
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  onClose: () => void
}) {
  const copy = dictionary.savingsGoals
  const [kind, setKind] = useState<GoalSourceKind>(goal?.goal.sourceKind ?? 'custom')
  const [startsOn, setStartsOn] = useState(goal?.goal.startsOn ?? today)
  const [dueOn, setDueOn] = useState(goal?.goal.dueOn ?? shiftCalendarDate(today, 30))
  const [selection, setSelection] = useState<ImportSelection | null>(null)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState('')
  const requestId = useRef<string>(null)
  const changeSelection = useCallback((next: ImportSelection | null, due?: string) => {
    setSelection(next)
    setError('')
    if (due) {
      setDueOn(due)
      setStartsOn((start) => start > due ? due : start)
    }
  }, [])
  const kinds = Object.entries(copy.sourceKinds).map(([value, label]) => ({ value, label }))

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    const amount = String(data.get('amount') ?? '').trim()
    const saved = String(data.get('prior-savings') ?? '').trim()
    const targetMinor = amount ? decimalToMinor(amount, market) : null
    const savedAlreadyMinor = saved ? decimalToMinor(saved, market) : 0
    if ((amount || kind === 'custom') && !targetMinor) return setError(copy.errors.invalidAmount)
    if (savedAlreadyMinor === null) return setError(copy.errors.invalidAmount)
    if (!goal && kind !== 'custom' && !selection) return setError(copy.errors.invalidSource)
    requestId.current ??= crypto.randomUUID()
    const common = { requestId: requestId.current, startsOn, dueOn, savedAlreadyMinor }
    setError('')
    startTransition(async () => {
      try {
        const result = goal ? await editSavingsGoalAction({ ...common, id: goal.goal.id, name, targetMinor })
          : await createSavingsGoalAction(newGoalInput(common, name, targetMinor, selection))
        if (result.ok) {
          notifySuccess(dictionary, 'goalSaved')
          onClose()
        } else setError(copy.errors[result.error])
      } catch {
        setError(copy.errors.unavailable)
      }
    })
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{goal ? copy.editGoal : copy.addGoal}</DialogTitle>
          <DialogDescription>{copy.reserveHint}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          {!goal && <div className="space-y-1.5">
            <Label htmlFor="savings-kind">{copy.source}</Label>
            <Select items={kinds} value={kind} onValueChange={(value) => {
              if (!value || value === kind) return
              setKind(value)
              changeSelection(null)
            }}>
              <SelectTrigger id="savings-kind" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent align="start" alignItemWithTrigger={false}>
                {kinds.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>}
          {(goal || kind === 'custom') && <Label className="grid gap-1.5">
            {copy.goalName}<Input required name="name" maxLength={160} defaultValue={goal?.goal.name} />
          </Label>}
          {!goal && kind !== 'custom' && <GoalImportFields key={kind} kind={kind} dictionary={dictionary}
            market={market} locale={locale} today={today} onSelection={changeSelection} />}
          {goal && kind !== 'custom' && <p className="rounded-lg bg-muted px-3 py-2 text-sm">
            {copy.sourceBalance} <strong className="tabular-nums">{formatMoney(goal.sourceBalanceMinor, market, locale)}</strong>
          </p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5" key={kind}>
              <Label htmlFor="savings-goal-amount">{kind === 'custom' ? copy.target : copy.linkedAmount} ({market.currencyCode})</Label>
              <Input id="savings-goal-amount" name="amount" required={kind === 'custom'} inputMode="decimal"
                placeholder={kind === 'custom' ? undefined : copy.fullBalance}
                aria-describedby={kind === 'custom' ? undefined : 'savings-partial-help'}
                defaultValue={goal?.goal.targetMinor ? minorToDecimal(goal.goal.targetMinor, market) : ''} />
              {kind !== 'custom' && <p id="savings-partial-help" className="text-xs text-muted-foreground">{copy.partialAmountHelp}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="savings-goal-prior">{goal ? copy.addPriorSavings : copy.alreadySaved} ({market.currencyCode})</Label>
              <Input id="savings-goal-prior" name="prior-savings" placeholder="0" inputMode="decimal" aria-describedby="savings-prior-help" />
              <p id="savings-prior-help" className="text-xs text-muted-foreground">{copy.priorSavingsHelp}</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Label className="grid gap-1.5">
              {copy.startsOn}
              <Input type="date" required value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
            </Label>
            <Label className="grid gap-1.5">
              {copy.dueOn}
              <Input type="date" required min={startsOn} value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
            </Label>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={onClose}>{dictionary.cancel}</Button>
            <Button type="submit" variant={goal ? 'success' : 'add'} size="lg" disabled={pending || (!goal && kind !== 'custom' && !selection)}>
              {pending ? dictionary.saving : goal ? dictionary.save : copy.addGoal}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function newGoalInput(
  common: Pick<CreateSavingsGoalInput, 'requestId' | 'startsOn' | 'dueOn' | 'savedAlreadyMinor'>,
  name: string,
  amount: number | null,
  selection: ImportSelection | null,
): CreateSavingsGoalInput {
  if (!selection) return { ...common, sourceKind: 'custom', name, targetMinor: amount ?? 0 }
  const { sourceKind, sourceId, sourcePeriod } = selection
  if (sourceKind === 'recurringBill') return { ...common, sourceKind, sourceId, sourcePeriod: sourcePeriod ?? '', targetMinor: amount }
  return { ...common, sourceKind, sourceId, sourcePeriod, targetMinor: amount }
}
