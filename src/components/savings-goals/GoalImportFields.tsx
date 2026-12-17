'use client'

import { useEffect, useState } from 'react'

import { getSavingsChoicesAction, previewSavingsSourceAction } from '@/actions/savings-goals'
import { Combobox, ComboboxContent, ComboboxInput, ComboboxInputGroup, ComboboxItem, ComboboxTrigger } from '@/components/ui/combobox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import { formatMoney } from '@/lib/money'
import type { MarketProfile } from '@/lib/market'
import type { GoalChoice } from '@/lib/savings-goals'
import type { CreateSavingsGoalInput } from '@/services/savings-goals'

export type SavingsImport = Extract<CreateSavingsGoalInput, { sourceId: string }>
export type ImportSelection = Omit<SavingsImport, 'requestId' | 'startsOn' | 'dueOn'> & { sourcePeriod?: string }

export function GoalImportFields({ kind, dictionary, market, locale, today, onSelection }: {
  kind: SavingsImport['sourceKind']
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  today: string
  onSelection: (selection: ImportSelection | null, dueOn?: string) => void
}) {
  const copy = dictionary.savingsGoals
  const [choices, setChoices] = useState<GoalChoice[] | null>(null)
  const [selection, setSelection] = useState<GoalChoice | null>(null)
  const [period, setPeriod] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<{ amountMinor: number; estimated?: boolean } | null>(null)

  useEffect(() => {
    let active = true
    void getSavingsChoicesAction(kind).then((result) => {
      if (!active) return
      setChoices(result.ok ? result.data : [])
      if (!result.ok) setError(copy.errors[result.error])
    }, () => { if (active) { setChoices([]); setError(copy.errors.unavailable) } })
    return () => { active = false }
  }, [kind, copy.errors])

  const sourceId = selection?.id
  useEffect(() => {
    if (!sourceId || (kind === 'recurringBill' && !/^\d{4}-\d{2}-\d{2}$/.test(period))) return
    if (kind === 'payroll' && period && !/^\d{4}-\d{2}$/.test(period)) return
    let active = true
    const link = { sourceKind: kind, sourceId, sourcePeriod: period || undefined }
    void previewSavingsSourceAction(link).then((result) => {
      if (!active) return
      if (result.ok) {
        setPreview(result.data)
        onSelection(link, result.data.dueOn)
      } else {
        setError(copy.errors[result.error])
      }
    }, () => { if (active) setError(copy.errors.unavailable) })
    return () => { active = false }
  }, [copy.errors, kind, onSelection, period, sourceId])

  function change(choice: GoalChoice | null, nextPeriod: string) {
    if (choice?.id === selection?.id && nextPeriod === period) return
    onSelection(null)
    setError('')
    setPreview(null)
    setSelection(choice)
    setPeriod(nextPeriod)
  }

  return (
    <div className="space-y-3">
      <Label htmlFor="savings-source">{copy.chooseSource}</Label>
      <Combobox items={choices ?? []} value={selection} itemToStringLabel={(choice) => choice.label}
        disabled={!choices} onValueChange={(choice) => change(choice, kind === 'recurringBill' ? choice?.dueOn ?? ''
          : kind === 'payroll' && choice?.canForecast ? today.slice(0, 7) : '')}>
        <ComboboxInputGroup>
          <ComboboxInput id="savings-source" placeholder={choices ? copy.chooseSource : dictionary.loading} />
          <ComboboxTrigger aria-label={copy.chooseSource} />
        </ComboboxInputGroup>
        <ComboboxContent emptyText={copy.noSources}>
          {(choice: GoalChoice) => <ComboboxItem key={choice.id} value={choice}>{choice.label}</ComboboxItem>}
        </ComboboxContent>
      </Combobox>
      {selection && kind === 'recurringBill' && <Label className="grid gap-1.5">
        {copy.billOccurrence}
        <Input type="date" required value={period} onChange={(event) => change(selection, event.target.value)} />
      </Label>}
      {selection?.canForecast && kind === 'payroll' && <div className="space-y-1.5">
        <Label className="grid gap-1.5">
          {copy.salaryMonth}
          <Input type="month" value={period} onChange={(event) => change(selection, event.target.value)} />
        </Label>
        <p className="text-xs text-muted-foreground">{copy.payrollHint}</p>
      </div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {selection && !error && <div role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">
        {preview ? <>{copy.sourceBalance} <strong className="tabular-nums">{formatMoney(preview.amountMinor, market, locale)}</strong>
          {preview.estimated && <span className="ml-2 text-muted-foreground">{copy.estimate}</span>}</> : dictionary.loading}
      </div>}
    </div>
  )
}
