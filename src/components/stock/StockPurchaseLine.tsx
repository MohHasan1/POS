import { Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'

import type { PurchaseChoice } from './StockPurchasePicker'

type PurchaseFields = { quantity: string; price: string; vat: string }
export type PurchaseDraft = PurchaseChoice & PurchaseFields

export function StockPurchaseLine({ dictionary, market, row, total, units, onChange, onRemove, onUnitChange }: {
  dictionary: Dictionary
  market: MarketProfile
  row: PurchaseDraft
  total?: number
  units: PurchaseChoice[]
  onChange: (patch: Partial<PurchaseFields>) => void
  onRemove: () => void
  onUnitChange: (choice: PurchaseChoice) => void
}) {
  const copy = dictionary.stock
  const unitId = 'restock-unit-' + row.key
  return (
    <div className="space-y-3 rounded-lg bg-muted/30 p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-medium">{row.product.nameEnglish}{units.length === 1 && ' · ' + row.unit.name}</p>
          <p className="text-xs text-muted-foreground">{copy.pieces}: {Number(row.quantity) * row.unit.pieces}</p>
        </div>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={dictionary.remove} onClick={onRemove}><Trash2 /></Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {units.length > 1 && (
          <div className="space-y-1.5">
            <Label htmlFor={unitId}>{copy.unit}</Label>
            <Select value={row.key} onValueChange={(selected) => {
              const choice = units.find(({ key }) => key === selected)
              if (choice && choice.key !== row.key) onUnitChange(choice)
            }}>
              <SelectTrigger id={unitId} className="w-full"><SelectValue>{row.unit.name}</SelectValue></SelectTrigger>
              <SelectContent>{units.map(({ key, unit }) => <SelectItem value={key} key={key}>{unit.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}
        <Label className="grid gap-1.5">{dictionary.quantity}
          <Input type="number" min={1} step={1} value={row.quantity} required onChange={(event) => onChange({ quantity: event.target.value })} />
        </Label>
        <Label className="grid gap-1.5 leading-snug">{copy.buyingPriceForUnit.replace('{unit}', () => row.unit.name)}
          <Input inputMode="decimal" value={row.price} required placeholder="0.00" onChange={(event) => onChange({ price: event.target.value })} />
        </Label>
        {market.taxMode === 'saudiVat' && (
          <Label className="grid gap-1.5">{copy.excludedVat}
            <Input inputMode="decimal" value={row.vat} placeholder="0.00" onChange={(event) => onChange({ vat: event.target.value })} />
          </Label>
        )}
        <div className="self-end">
          <p className="text-xs text-muted-foreground">{dictionary.total}</p>
          <p className="font-semibold tabular-nums">{total === undefined ? '—' : formatMoney(total, market, market.locale)}</p>
        </div>
      </div>
    </div>
  )
}
