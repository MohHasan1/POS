import { useId } from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Dictionary } from '@/lib/localization'
import { baseStockUnit } from '@/lib/stock'
import { stockCountDraft, type StockCountDraft, type StockCountMode, type StockCountPreview } from '@/lib/stock-count'
import { stockUnitLabel } from '@/lib/stock-unit-definitions'

type QuantityUnit = { key: string; name: string; pieces: number }

export function StockCountFields({ dictionary, numberLocale, onHand, units, draft, preview, onChange, disabled }: {
  dictionary: Dictionary
  numberLocale: string
  onHand: number
  units: QuantityUnit[]
  draft: StockCountDraft
  preview: StockCountPreview
  onChange: (draft: StockCountDraft) => void
  disabled: boolean
}) {
  const copy = dictionary.stock
  const unitId = useId()
  const labels = { set: copy.setCount, add: copy.addCount, remove: copy.removeCount }
  const inputLabels = { set: copy.counted, add: copy.addQuantity, remove: copy.removeQuantity }
  const showUnit = draft.mode !== 'set' && units.length > 1
  const unitLabel = (unit: QuantityUnit) => unit.key === baseStockUnit
    ? copy.piece : stockUnitLabel(unit.name, unit.pieces, copy.pieces)
  const selectedUnit = units.find(({ key }) => key === draft.unitKey)
  const number = (value: number) => value.toLocaleString(numberLocale)
  const pieces = copy.pieces.toLocaleLowerCase(numberLocale)
  const pieceCount = (value: number) => {
    const unit = Math.abs(value) === 1 ? copy.piece.toLocaleLowerCase(numberLocale) : pieces
    return `${number(value)} ${unit}`
  }
  const errors = {
    invalid: copy.invalidCount,
    insufficient: copy.insufficientCount.replace('{count}', pieceCount(Math.max(0, onHand))),
    belowZero: copy.belowZeroCount.replace('{count}', pieceCount(-onHand)),
  }
  const error = preview.status === 'invalid' || preview.status === 'insufficient' || preview.status === 'belowZero'
    ? errors[preview.status] : undefined

  return (
    <Tabs value={draft.mode} onValueChange={(mode) => onChange(stockCountDraft(mode as StockCountMode, onHand))}>
      <TabsList aria-label={copy.adjust} className="grid w-full grid-cols-3">
        {Object.entries(labels).map(([key, label]) => (
          <TabsTrigger key={key} value={key} disabled={disabled} className="min-w-0 px-1">{label}</TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={draft.mode} className="mt-3 space-y-3">
        <div className={showUnit ? 'grid grid-cols-2 items-end gap-3' : undefined}>
          <Label className="grid min-w-0 gap-1.5 leading-snug">
            {inputLabels[draft.mode]}{draft.mode !== 'set' && !showUnit && ` (${pieces})`}
            <Input type="number" inputMode="numeric" min={draft.mode === 'set' ? 0 : 1} step={1} required
              className="h-10 tabular-nums" value={draft.quantity} disabled={disabled} aria-invalid={!!error}
              onChange={(event) => onChange({ ...draft, quantity: event.target.value })} />
          </Label>
          {showUnit && <div className="min-w-0 space-y-1.5">
            <Label htmlFor={unitId}>{copy.unit}</Label>
            <Select value={draft.unitKey} disabled={disabled}
              onValueChange={(key) => { if (key) onChange({ ...draft, unitKey: key }) }}>
              <SelectTrigger id={unitId} className="h-10 w-full">
                <SelectValue>{selectedUnit && unitLabel(selectedUnit)}</SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {units.map((unit) => (
                  <SelectItem key={unit.key} value={unit.key}>{unitLabel(unit)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>}
        </div>
        <div role="status" className="rounded-lg bg-muted/50 px-3 py-2.5 text-sm tabular-nums">
          {preview.status === 'ready' ? (
            <p className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted-foreground">{copy.balance}</span>
              <span>{number(onHand)} {preview.change > 0 ? '+' : '−'} {number(Math.abs(preview.change))} ={' '}
                <strong className="text-base">{pieceCount(preview.countedPieces)}</strong>
              </span>
            </p>
          ) : (
            <p>{copy.onHand} · <strong>{pieceCount(onHand)}</strong></p>
          )}
          {error && <p className="mt-1 text-destructive">{error}</p>}
          {preview.status === 'unchanged' && <p className="mt-1 text-muted-foreground">{copy.unchangedCount}</p>}
        </div>
      </TabsContent>
    </Tabs>
  )
}
