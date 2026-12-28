'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { useRef, useState, useTransition, type FormEvent } from 'react'

import { saveSavingsAdjustmentAction } from '@/actions/savings-goals'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { Dictionary } from '@/lib/localization'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'
import type { GoalView, SavingsDashboard } from '@/lib/savings-goals'

export function SavingsAdjustmentDialog({ view, dashboard, dictionary, locale, onClose }: {
  view: GoalView
  dashboard: SavingsDashboard
  dictionary: Dictionary
  locale: string
  onClose: () => void
}) {
  const { market, today, funds } = dashboard
  const copy = dictionary.savingsGoals
  const canSave = view.stillNeededMinor > 0 && view.status !== 'upcoming'
  const canRelease = view.savedMinor > 0
  const [mode, setMode] = useState<'save' | 'release'>(canSave ? 'save' : 'release')
  const [amount, setAmount] = useState(view.suggestedMinor ? minorToDecimal(view.suggestedMinor, market) : '')
  const [overBudgetConfirmed, setOverBudgetConfirmed] = useState(false)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState('')
  const requestId = useRef<string>(null)
  const money = (value: number) => formatMoney(value, market, locale)

  const minor = decimalToMinor(amount, market)
  const release = mode === 'release'
  const limit = release ? view.savedMinor : view.stillNeededMinor
  const overBudget = !release && ((minor ?? 0) > funds.leftTodayMinor || error === copy.errors.aboveBudget)
  const options = [
    ...(canSave ? [{ value: 'save' as const, label: copy.saveAction }] : []),
    ...(canRelease ? [{ value: 'release' as const, label: copy.releaseAction }] : []),
  ]

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!minor || minor > limit) return setError(copy.errors.invalidAmount)
    if (overBudget && !overBudgetConfirmed) return
    const id = requestId.current ??= crypto.randomUUID()
    const note = String(new FormData(event.currentTarget).get('note') ?? '').trim()
    setError('')
    startTransition(async () => {
      try {
        const result = await saveSavingsAdjustmentAction({
          goalId: view.goal.id, requestId: id, businessDate: today, aboveBudgetConfirmed: overBudgetConfirmed,
          deltaMinor: release ? -minor : minor, note,
        })
        if (result.ok) {
          notifySuccess(dictionary, release ? 'savingsReleased' : 'savingsReserved')
          onClose()
        } else {
          if (result.error === 'aboveBudget') setOverBudgetConfirmed(false)
          setError(copy.errors[result.error])
        }
      } catch {
        setError(copy.errors.unavailable)
      }
    })
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{(release ? copy.releaseHeading : copy.adjustHeading).replace('{name}', view.goal.name)}</DialogTitle>
          <DialogDescription>{release ? copy.releaseHint : copy.reserveHint}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          {options.length > 1 && <ChoiceGroup label={copy.reserveHint} value={mode} options={options}
            disabled={pending} onChange={(value) => {
              setMode(value)
              setAmount(value === 'save' && view.suggestedMinor ? minorToDecimal(view.suggestedMinor, market) : '')
              setError('')
              setOverBudgetConfirmed(false)
            }} />}
          <div className="grid gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
            <div className="flex justify-between gap-2"><span>{release ? copy.reserved : copy.needed}</span><strong>{money(limit)}</strong></div>
            {!release && <div className="flex justify-between gap-2"><span>{copy.available}</span><strong>{money(funds.leftTodayMinor)}</strong></div>}
          </div>
          <Label className="grid gap-1.5">
            {dictionary.amount} ({market.currencyCode})
            <Input required inputMode="decimal" value={amount} onChange={(event) => {
              setAmount(event.target.value)
              setOverBudgetConfirmed(false)
              setError('')
            }} />
          </Label>
          <Label className="grid gap-1.5">{dictionary.note}<Textarea name="note" maxLength={500} /></Label>
          {overBudget && <Label className="flex items-start gap-2 rounded-lg bg-warning-muted p-3 text-warning-text">
            <Checkbox checked={overBudgetConfirmed} onCheckedChange={(checked) => setOverBudgetConfirmed(checked === true)} />
            {copy.overBudgetConfirm}
          </Label>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={onClose}>{dictionary.cancel}</Button>
            <Button type="submit" variant={release ? 'destructive-subtle' : 'success'} size="lg"
              disabled={pending || (overBudget && !overBudgetConfirmed)}>
              {pending ? dictionary.saving : release ? copy.releaseAction : copy.confirmSaving}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
