import { ChoiceGroup } from '@/components/ui/choice-group'
import { FigureHelp } from '@/components/ui/figure-help'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'

export function HistoricalSaleHeader({ dictionary, date, today, saudi, onDateChange }: {
  dictionary: Dictionary
  date: string
  today: string
  saudi: boolean
  onDateChange: (date: string) => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card p-3 text-sm">
      <div className="flex items-center gap-1 font-medium">
        {dictionary.historicalPaperSale}
        {saudi && (
          <FigureHelp dictionary={dictionary} label={dictionary.historicalPaperSale}>
            <p className="text-sm">{dictionary.saudiPastSaleNotice}</p>
          </FigureHelp>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="historical-sale-date">
          {dictionary.originalSaleDate} <span className="text-destructive" aria-hidden="true">*</span>
        </Label>
        <Input id="historical-sale-date" className="w-auto max-w-full" type="date" max={today}
          required value={date} onChange={(event) => onDateChange(event.target.value)} />
      </div>
    </div>
  )
}

export type HistoricalStockChoice = 'deduct' | 'keep'

export function HistoricalStockChoiceField({ dictionary, value, onChange, hasStock, disabled }: {
  dictionary: Dictionary
  value: HistoricalStockChoice | null
  onChange: (choice: HistoricalStockChoice) => void
  hasStock: boolean
  disabled: boolean
}) {
  const copy = dictionary.stock
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-sm font-medium">
        {copy.deductHistorical} <span className="text-destructive" aria-hidden="true">*</span>
      </legend>
      <p className="text-sm text-muted-foreground">{hasStock ? copy.deductHint : copy.noStockItems}</p>
      <ChoiceGroup label={copy.deductHistorical} value={value} onChange={onChange} required disabled={disabled}
        options={[{ value: 'deduct', label: copy.deductFromStock }, { value: 'keep', label: copy.keepStock }]} />
    </fieldset>
  )
}
