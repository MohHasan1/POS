import { Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatStockRate, parseStockCostRate, stockRateDecimal, stockRateSnapshot } from '@/lib/stock-cost-rate'
import { formatMoney } from '@/lib/money'
import { countValue, type CountPrice } from '@/lib/stock-count-cost'
import { stockUnitLabel } from '@/lib/stock-unit-definitions'

import type { PurchaseChoice } from './StockPurchasePicker'

type PurchaseFields = { itemId?: string; quantity: string; price: string; vat: string; manualCost: string; selected: boolean }
export type PurchaseDraft = PurchaseChoice & PurchaseFields

export function StockPurchaseLine({ dictionary, market, row, total, chargeMinor, chargeFields, exactTotal, stockOnly, countPrice, units, onChange, onRemove, onUnitChange, selectable, disabled }: {
  dictionary: Dictionary
  market: MarketProfile
  row: PurchaseDraft
  total?: number
  chargeMinor?: number
  chargeFields?: ReactNode
  exactTotal?: boolean
  stockOnly?: boolean
  selectable?: boolean
  disabled?: boolean
  countPrice?: CountPrice
  units: PurchaseChoice[]
  onChange: (patch: Partial<PurchaseFields>) => void
  onRemove?: () => void
  onUnitChange: (choice: PurchaseChoice) => void
}) {
  const copy = dictionary.stock
  const manualSubminor = row.manualCost.trim() ? parseStockCostRate(row.manualCost, market) : undefined
  const price = manualSubminor === undefined ? countPrice : manualSubminor === null ? undefined :
    { unitKey: row.unit.key, unitName: row.unit.name, pieces: row.unit.pieces, ...stockRateSnapshot(manualSubminor), source: 'manual' as const }
  const pieces = Number(row.quantity) * row.unit.pieces
  const preview = row.selected && price && Number.isSafeInteger(pieces) && pieces > 0 ? countValue(price, pieces) : undefined
  const unitId = 'restock-unit-' + row.key
  const unitLabel = (unit: PurchaseChoice['unit']) => stockUnitLabel(unit.name, unit.pieces, copy.pieces)
  return (
    <div className="space-y-3 rounded-lg bg-muted/30 p-3">
      <div className="flex items-center gap-2">
        {selectable && (
          <Checkbox checked={row.selected} disabled={disabled}
            aria-label={copy.restockCartItem.replace('{product}', () => row.product.nameEnglish)}
            onCheckedChange={(checked) => onChange({ selected: checked === true })} />
        )}
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p className="font-medium">{row.product.nameEnglish}</p>
          {row.selected && <p className="text-xs text-muted-foreground">{copy.pieces}: {pieces}</p>}
        </div>
        {onRemove && (
          <Button type="button" size="icon" variant="destructive-subtle" aria-label={dictionary.remove} onClick={onRemove}>
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </div>
      {row.selected && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor={unitId}>{copy.unit}</Label>
          <Select value={row.key} onValueChange={(selected) => {
            const choice = units.find(({ key }) => key === selected)
            if (choice && choice.key !== row.key) onUnitChange(choice)
          }}>
            <SelectTrigger id={unitId} className="w-full"><SelectValue>{unitLabel(row.unit)}</SelectValue></SelectTrigger>
            <SelectContent align="start" alignItemWithTrigger={false}>
              {units.map(({ key, unit }) => <SelectItem value={key} key={key}>{unitLabel(unit)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Label className="grid gap-1.5">{dictionary.quantity}
          <Input id={`restock-quantity-${row.key}`} type="number" min={1} step={1} value={row.quantity} required
            onChange={(event) => onChange({ quantity: event.target.value })} />
        </Label>
        {stockOnly ? (
          <Label key="inventory-cost" className="grid gap-1.5 leading-snug">
            {market.taxMode === 'saudiVat' ? copy.existingStockUnitCostExVat : copy.existingStockUnitCost}
            <Input inputMode="decimal" value={row.manualCost} onChange={(event) => onChange({ manualCost: event.target.value })}
              placeholder={countPrice?.unitKey === row.unit.key ? stockRateDecimal(countPrice.amountMinor, countPrice.amountSubminor, market) : ''} />
          </Label>
        ) : (
          <Label key="purchase-price" className="grid gap-1.5 leading-snug">{exactTotal ? copy.totalBuyingPrice : copy.buyingPriceForUnit.replace('{unit}', () => unitLabel(row.unit))}
            <Input inputMode="decimal" value={row.price} required placeholder="0.00" onChange={(event) => onChange({ price: event.target.value })} />
          </Label>
        )}
        {!stockOnly && market.taxMode === 'saudiVat' && (
          <Label className="grid gap-1.5">{copy.excludedVat}
            <Input inputMode="decimal" value={row.vat} placeholder="0.00" onChange={(event) => onChange({ vat: event.target.value })} />
          </Label>
        )}
        {!stockOnly && !exactTotal && <div className="self-end">
          <p className="text-xs text-muted-foreground">{dictionary.total}</p>
          <p className="font-semibold tabular-nums">{total === undefined ? '—' : formatMoney(total, market, market.locale)}</p>
        </div>}
      </div>}
      {row.selected && !!chargeMinor && <p className="text-xs text-muted-foreground">
        {dictionary.purchaseDetails.chargeShare} · {formatMoney(chargeMinor, market, market.locale)}
      </p>}
      {row.selected && chargeFields}
      {row.selected && stockOnly && <div className="flex flex-wrap justify-between gap-2 text-sm">
        <span className="text-muted-foreground">{countPrice
          ? `${copy.suggestedCost} · ${formatStockRate(countPrice.amountMinor, countPrice.amountSubminor, market, market.locale)} / ${countPrice.unitName}`
          : copy.noSuggestedCost}</span>
        <span>{copy.initialCost} <strong>{preview === undefined ? copy.costNotSet : formatMoney(preview, market)}</strong></span>
      </div>}
    </div>
  )
}
