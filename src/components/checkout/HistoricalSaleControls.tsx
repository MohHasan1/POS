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
    <div className="grid min-w-0 gap-1 bg-card px-3 pt-3">
      <div className="flex items-center gap-1">
        <Label htmlFor="historical-sale-date">
          {dictionary.originalSaleDate} <span className="text-destructive" aria-hidden="true">*</span>
        </Label>
        {saudi && (
          <FigureHelp dictionary={dictionary} label={dictionary.originalSaleDate}>
            <p className="text-sm">{dictionary.saudiPastSaleNotice}</p>
          </FigureHelp>
        )}
      </div>
      <Input id="historical-sale-date" className="w-full min-w-0" type="date" max={today}
        required value={date} onChange={(event) => onDateChange(event.target.value)} />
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
