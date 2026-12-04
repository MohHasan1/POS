import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { minorToDecimal } from '@/lib/money'

export function CashForTomorrowField({ dictionary, id, market, onChange, remainingCash, value }: {
  dictionary: Dictionary
  id: string
  market: MarketProfile
  onChange: (amount: string) => void
  remainingCash: number
  value: string
}) {
  const copy = dictionary.cashSummary
  return (
    <fieldset className="space-y-2 rounded-lg bg-muted/40 p-3">
      <legend className="px-1 text-sm font-semibold">{copy.cashForTomorrow}</legend>
      <p className="text-sm text-muted-foreground">{copy.cashForTomorrowHelp}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-28 flex-1 space-y-1.5">
          <Label htmlFor={id}>{dictionary.amount} · {market.currencyCode}</Label>
          <Input id={id} inputMode="decimal" placeholder="0" value={value} onChange={(event) => onChange(event.target.value)} />
        </div>
        <Button type="button" variant="outline" disabled={remainingCash <= 0}
          onClick={() => onChange(minorToDecimal(remainingCash, market))}>
          {copy.useRemainingCash}
        </Button>
      </div>
    </fieldset>
  )
}
