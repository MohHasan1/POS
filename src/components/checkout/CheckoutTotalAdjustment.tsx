'use client'

import { useId } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney, minorToDecimal } from '@/lib/money'

export function CheckoutTotalAdjustment({ dictionary, market, locale, originalMinor, adjustedMinor, value, disabled, onChange }: {
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  originalMinor: number
  adjustedMinor: number | null
  value: string | null
  disabled: boolean
  onChange: (value: string | null) => void
}) {
  const id = useId()
  if (value === null) {
    return <Button type="button" variant="outline" className="justify-self-start" disabled={disabled}
      onClick={() => onChange(minorToDecimal(originalMinor, market))}>{dictionary.adjustFinalTotal}</Button>
  }

  const difference = adjustedMinor === null ? null : adjustedMinor - originalMinor
  return (
    <div className="space-y-2 rounded-lg bg-muted/50 p-3">
      <Label htmlFor={id}>{dictionary.adjustFinalTotal}</Label>
      <div className="flex gap-2">
        <Input id={id} value={value} inputMode="decimal" className="min-w-0 bg-background" disabled={disabled}
          aria-invalid={adjustedMinor === null || undefined} aria-describedby={`${id}-difference`}
          onChange={(event) => onChange(event.target.value)} />
        <Button type="button" variant="outline" disabled={disabled} onClick={() => onChange(null)}>{dictionary.resetFinalTotal}</Button>
      </div>
      <p id={`${id}-difference`} aria-live="polite" className="text-sm tabular-nums text-muted-foreground">
        {difference === null ? dictionary.finalTotalInvalid : (
          <>{dictionary.finalTotalAdjustment} <strong>{difference > 0 ? '+' : ''}{formatMoney(difference, market, locale)}</strong></>
        )}
      </p>
    </div>
  )
}
