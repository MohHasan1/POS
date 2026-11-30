import Link from 'next/link'

import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import { baseStockUnit, stockUnits } from '@/lib/stock'
import type { Product } from '@/payload-types'

export type StockUnitDraft = {
  key: string
  name: string
  pieces: number
  buy: boolean
  sell: boolean
  price: string
  externalCode: string
}

export function StockUnitSettings({ dictionary, product, units, onChange }: {
  dictionary: Dictionary
  product: Product
  units: StockUnitDraft[]
  onChange: (change: (units: StockUnitDraft[]) => StockUnitDraft[]) => void
}) {
  const copy = dictionary.stock
  const printable = new Set(stockUnits(product).filter(({ buy, sell }) => buy || sell).map(({ key }) => key))
  const existing = new Set([baseStockUnit, ...(product.stockUnits ?? []).map(({ key }) => key)])
  const defaultKey = units.find(({ sell }) => sell)?.key

  function update(key: string, patch: Partial<StockUnitDraft>) {
    onChange((current) => current.map((unit) => unit.key === key ? { ...unit, ...patch } : unit))
  }

  function changePackSize(key: string) {
    const replacementKey = crypto.randomUUID()
    onChange((current) => current.flatMap((unit) => unit.key === key
      ? [{ ...unit, key: replacementKey }, { ...unit, buy: false, sell: false, externalCode: '' }]
      : [unit]))
  }

  return (
    <section className="space-y-3">
      <h3 className="font-semibold">{copy.units}</h3>
      {units.map((unit) => (
        <div key={unit.key} className="space-y-3 rounded-lg bg-muted/35 p-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Label className="grid gap-1.5">{copy.unitName}
              <Input value={unit.name} required maxLength={60} onChange={(event) => update(unit.key, { name: event.target.value })} />
            </Label>
            <Label className="grid gap-1.5">{copy.piecesPerUnit}
              <Input type="number" min={1} step={1} value={unit.pieces || ''} disabled={existing.has(unit.key)}
                onChange={(event) => update(unit.key, { pieces: Number(event.target.value) })} required />
            </Label>
            <Label className="grid gap-1.5">{copy.externalCode}
              <Input value={unit.externalCode} maxLength={80} onChange={(event) => update(unit.key, { externalCode: event.target.value })} />
            </Label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Label><Checkbox checked={unit.buy} onCheckedChange={(checked) => update(unit.key, { buy: checked === true })} />{copy.buy}</Label>
            <Label><Checkbox checked={unit.sell} onCheckedChange={(checked) => update(unit.key, { sell: checked === true })} />{copy.sell}</Label>
            {unit.key === defaultKey ? <Badge variant="secondary">{copy.defaultUnit}</Badge> : unit.sell && (
              <Button type="button" size="sm" variant="ghost" onClick={() => onChange((current) =>
                [unit, ...current.filter(({ key }) => key !== unit.key)])}>{copy.makeDefault}</Button>
            )}
            {printable.has(unit.key) && <PrintStockLabel productId={product.id} unit={unit.key} label={copy.printLabel} />}
            {unit.key !== baseStockUnit && existing.has(unit.key) && (unit.buy || unit.sell) && (
              <Button type="button" size="sm" variant="outline" title={copy.changePackSizeHint} disabled={units.length >= 30} onClick={() => changePackSize(unit.key)}>
                {copy.changePackSize}
              </Button>
            )}
            {!existing.has(unit.key) && (
              <Button type="button" size="sm" variant="ghost" onClick={() => onChange((current) =>
                current.filter(({ key }) => key !== unit.key))}>{dictionary.remove}</Button>
            )}
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" disabled={units.length >= 30} onClick={() => {
        const key = crypto.randomUUID()
        onChange((current) => [...current, { key, name: copy.pack, pieces: 12, buy: true, sell: true, price: '', externalCode: '' }])
      }}>{copy.newUnit}</Button>
    </section>
  )
}

export function PrintStockLabel({ productId, unit, label }: { productId: string; unit: string; label: string }) {
  return <Link className={buttonVariants({ variant: 'outline', size: 'sm' })}
    href={`/stock/products/${productId}/label?unit=${unit}`}>{label}</Link>
}
