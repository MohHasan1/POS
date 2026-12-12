'use client'

import { RotateCcw } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'
import { maxAdjustedSubtotalMinor, type CalculatedLine } from '@/lib/vat'
import { cn } from '@/lib/utils'

export function CheckoutLineTotals({ line, adjusted, dictionary, market, locale, onChange }: {
  line: CalculatedLine
  adjusted: boolean
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  onChange: (subtotal?: number) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const usesVat = market.taxMode === 'saudiVat'
  const money = (value: number) => formatMoney(value, market, locale)

  function parse(value: string) {
    const text = value.trim()
    const minor = decimalToMinor(/^\d+\.$/.test(text) ? `${text}0` : text, market)
    return minor !== null && minor <= maxAdjustedSubtotalMinor ? minor : null
  }

  return (
    <div className={cn('gap-2 rounded-md bg-muted/40 p-2 text-xs tabular-nums', usesVat ? 'grid grid-cols-3 items-end' : 'flex')}>
      <div className="min-w-0 space-y-1">
        <div className="flex min-h-5 items-center gap-1">
          <Label htmlFor={id} className="text-xs leading-snug text-muted-foreground">
            {usesVat ? dictionary.checkoutLineTotalExcludingVat : dictionary.checkoutLineTotal}
          </Label>
          {adjusted && <Button type="button" variant="ghost" size="icon-xs" aria-label={dictionary.resetFinalTotal}
            title={dictionary.resetFinalTotal} onClick={() => { setDraft(null); onChange() }}>
            <RotateCcw aria-hidden="true" />
          </Button>}
        </div>
        <Input id={id} inputMode="decimal" className="h-7 w-full min-w-0 bg-background px-1.5 text-sm"
          value={draft ?? minorToDecimal(line.netMinor, market)}
          aria-invalid={draft !== null && parse(draft) === null ? true : undefined}
          onChange={(event) => {
            const value = event.target.value
            setDraft(value)
            const minor = parse(value)
            if (minor !== null) onChange(minor)
          }}
          onBlur={() => setDraft(null)} />
      </div>
      {usesVat && <>
        <span className="pb-1 text-center">
          <span className="block text-muted-foreground">{dictionary.vat}</span>
          <span className="font-medium text-foreground">{money(line.vatMinor)}</span>
        </span>
        <span className="pb-1 text-right">
          <span className="block text-muted-foreground">{dictionary.priceIncludingVat}</span>
          <span className="font-semibold text-foreground">{money(line.totalMinor)}</span>
        </span>
      </>}
    </div>
  )
}
