'use client'

import { useId } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney, minorToDecimal } from '@/lib/money'

export function CheckoutTotalAdjustment({ dictionary, market, locale, originalMinor, adjustedMinor, totals, value, disabled, onChange }: {
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  originalMinor: number
  adjustedMinor: number | null
  totals: { totalMinor: number; vatMinor: number }
  value: string | null
  disabled: boolean
  onChange: (value: string | null) => void
}) {
  const id = useId()
  const usesVat = market.taxMode === 'saudiVat'
  if (value === null) {
    return <Button type="button" variant="outline" className="justify-self-start" disabled={disabled}
      onClick={() => onChange(minorToDecimal(originalMinor, market))}>
      {usesVat ? dictionary.adjustTotalBeforeVat : dictionary.adjustFinalTotal}
    </Button>
  }

  const difference = adjustedMinor === null ? null : adjustedMinor - originalMinor
  const money = (amount: number) => formatMoney(amount, market, locale)
  return (
    <div className="space-y-2 rounded-lg bg-muted/50 p-3">
      <Label htmlFor={id}>{usesVat ? dictionary.totalExcludingVat : dictionary.total}</Label>
      <div className="flex gap-2">
        <Input id={id} value={value} inputMode="decimal" className="min-w-0 bg-background" disabled={disabled}
          aria-invalid={adjustedMinor === null || undefined} aria-describedby={`${id}-difference`}
          onChange={(event) => onChange(event.target.value)} />
        <Button type="button" variant="outline" disabled={disabled} onClick={() => onChange(null)}>{dictionary.resetFinalTotal}</Button>
      </div>
      <div id={`${id}-difference`} aria-live="polite" className="text-sm tabular-nums text-muted-foreground">
        {difference === null ? <p>{usesVat ? dictionary.totalBeforeVatInvalid : dictionary.finalTotalInvalid}</p> : (
          <dl className="space-y-1">
            {difference !== 0 && (
              <div className="flex justify-between gap-2 font-semibold text-foreground">
                <dt>{difference < 0 ? dictionary.discount : dictionary.priceIncrease}</dt>
                <dd>{difference > 0 ? '+' : ''}{money(difference)}</dd>
              </div>
            )}
            {usesVat && (
              <>
                <div className="flex justify-between gap-2"><dt>{dictionary.vat}</dt><dd>{money(totals.vatMinor)}</dd></div>
                <div className="flex justify-between gap-2 font-medium text-foreground"><dt>{dictionary.totalIncludingVat}</dt><dd>{money(totals.totalMinor)}</dd></div>
              </>
            )}
          </dl>
        )}
      </div>
    </div>
  )
}
