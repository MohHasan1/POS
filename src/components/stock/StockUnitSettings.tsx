import Link from 'next/link'
import { Trash2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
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
  fallback: string
  externalCode: string
}

export function StockUnitSettings({ dictionary, currency, product, units, onChange }: {
  dictionary: Dictionary
  currency: string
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
    onChange((current) => current.map((unit) => unit.key === key
      ? { ...unit, key: replacementKey, price: '', fallback: '' }
      : unit))
  }

  return (
    <section className="space-y-3" aria-labelledby="stock-units">
      <h2 id="stock-units" className="font-semibold">{copy.units}</h2>
      <p className="text-xs text-muted-foreground">{copy.fallbackCost}</p>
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
          <div className="grid gap-3 sm:grid-cols-2">
            <Label className="grid gap-1.5">
              {copy.fallbackCostLabel} ({currency})
              <Input id={`stock-fallback-price-${unit.key}`} inputMode="decimal" value={unit.fallback}
                onChange={(event) => update(unit.key, { fallback: event.target.value })} />
            </Label>
            <Label className="grid gap-1.5">
              {copy.sellingPrice} ({currency})
              <Input id={`stock-selling-price-${unit.key}`} inputMode="decimal" required={unit.sell} value={unit.price}
                onChange={(event) => update(unit.key, { price: event.target.value })} />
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
              <Button type="button" size="sm" variant="outline" title={copy.changePackSizeHint} onClick={() => changePackSize(unit.key)}>
                {copy.changePackSize}
              </Button>
            )}
            <Dialog>
              <DialogTrigger disabled={units.length === 1} render={<Button type="button" size="sm" variant="destructive" />}>
                <Trash2 aria-hidden="true" />{copy.deleteUnit}
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{copy.confirmDeleteUnit.replace('{name}', unit.name || copy.unitName)}</DialogTitle>
                  <DialogDescription>{copy.deleteUnitHelp}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose render={<Button type="button" variant="cancel" />}>{dictionary.cancel}</DialogClose>
                  <DialogClose render={<Button type="button" variant="destructive" />}
                    onClick={() => onChange((current) => current.filter(({ key }) => key !== unit.key))}>
                    {copy.deleteUnit}
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" disabled={units.length >= 30} onClick={() => {
        const key = crypto.randomUUID()
        onChange((current) => [...current, { key, name: copy.pack, pieces: 12, buy: true, sell: true, price: '', fallback: '', externalCode: '' }])
      }}>{copy.newUnit}</Button>
    </section>
  )
}

export function PrintStockLabel({ productId, unit, label }: { productId: string; unit: string; label: string }) {
  return <Link className={buttonVariants({ variant: 'outline', size: 'sm' })}
    target="_blank" rel="noopener noreferrer" prefetch={false}
    href={`/stock/products/${productId}/label?unit=${unit}`}>{label}</Link>
}
