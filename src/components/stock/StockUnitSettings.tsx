import Link from 'next/link'
import { Trash2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import type { BuyingEstimate } from '@/lib/product-pricing'
import { baseStockUnit, stockUnits } from '@/lib/stock'
import { stockUnitDefinitionIdentity, type StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'
import type { Product } from '@/payload-types'

import { StockUnitBuyingPrices } from './StockUnitBuyingPrices'
import { StockUnitDefinitionSelect } from './StockUnitDefinitionSelect'

export type StockUnitDraft = {
  key: string
  definitionId?: string
  name: string
  pieces: number
  buy: boolean
  sell: boolean
  price: string
  fallback: string
  customBuyingPrice: string
  useCustomBuyingPrice: boolean
  externalCode: string
}

export function StockUnitSettings({ dictionary, market, product, units, definitions, estimates, onChange }: {
  dictionary: Dictionary
  market: MarketProfile
  product: Product
  units: StockUnitDraft[]
  definitions: StockUnitDefinitionSummary[]
  estimates: Record<string, BuyingEstimate>
  onChange: (change: (units: StockUnitDraft[]) => StockUnitDraft[]) => void
}) {
  const copy = dictionary.stock
  const printable = new Set(stockUnits(product).filter(({ buy, sell }) => buy || sell).map(({ key }) => key))
  const defaultKey = units.find(({ sell }) => sell)?.key
  const available = definitions.filter((definition) => !units.some((unit) => unit.definitionId
    ? unit.definitionId === definition.id
    : stockUnitDefinitionIdentity(unit.name, unit.pieces) === stockUnitDefinitionIdentity(definition.name, definition.pieces)))

  function update(key: string, patch: Partial<StockUnitDraft>) {
    onChange((current) => current.map((unit) => unit.key === key ? { ...unit, ...patch } : unit))
  }

  function addUnit(id: string) {
    const definition = available.find((unit) => unit.id === id)
    if (!definition) return
    const key = id === baseStockUnit && !product.stockUnits?.some((unit) => unit.key === baseStockUnit)
      && !units.some((unit) => unit.key === baseStockUnit) ? baseStockUnit : crypto.randomUUID()
    onChange((current) => [...current, {
      key, definitionId: id, name: definition.name, pieces: definition.pieces, buy: true, sell: true,
      price: '', fallback: '', customBuyingPrice: '', useCustomBuyingPrice: false, externalCode: '',
    }])
  }

  return (
    <section className="space-y-3" aria-labelledby="stock-units">
      <h2 id="stock-units" className="font-semibold">{copy.units}</h2>
      <p className="text-xs text-muted-foreground">{market.taxMode === 'saudiVat' ? copy.buyingPriceNoticeVat : copy.buyingPriceNotice}</p>
      {units.map((unit) => (
        <div key={unit.key} className="space-y-3 rounded-lg bg-muted/35 p-3">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold">{unit.definitionId === baseStockUnit ? copy.piece : unit.name}</h3>
            <p className="text-xs text-muted-foreground">{copy.piecesPerUnit} · {unit.pieces}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Label className="grid gap-1.5">{copy.externalCode}
              <Input value={unit.externalCode} maxLength={80} onChange={(event) => update(unit.key, { externalCode: event.target.value })} />
            </Label>
            <Label className="grid gap-1.5">
              {copy.sellingPrice} ({market.currencyCode})
              <Input id={`stock-selling-price-${unit.key}`} inputMode="decimal" required={unit.sell} value={unit.price}
                onChange={(event) => update(unit.key, { price: event.target.value })} />
            </Label>
          </div>
          <StockUnitBuyingPrices dictionary={dictionary} market={market} unit={unit} estimate={estimates[unit.key]}
            onChange={(patch) => update(unit.key, patch)} />
          <div className="flex flex-wrap items-center gap-3">
            <Label><Checkbox checked={unit.buy} onCheckedChange={(checked) => update(unit.key, { buy: checked === true })} />{copy.buy}</Label>
            <Label><Checkbox checked={unit.sell} onCheckedChange={(checked) => update(unit.key, { sell: checked === true })} />{copy.sell}</Label>
            {unit.key === defaultKey ? <Badge variant="secondary">{copy.defaultUnit}</Badge> : unit.sell && (
              <Button type="button" size="sm" variant="ghost" onClick={() => onChange((current) =>
                [unit, ...current.filter(({ key }) => key !== unit.key)])}>{copy.makeDefault}</Button>
            )}
            {printable.has(unit.key) && <PrintStockLabel productId={product.id} unit={unit.key} label={copy.printLabel} />}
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
      <div className="flex flex-wrap items-end gap-3">
        {units.length < 30 && <StockUnitDefinitionSelect dictionary={dictionary} units={available} label={copy.newUnit}
          value={null} onChange={addUnit} />}
        <Link href="/stock/units" className={buttonVariants({ variant: 'outline' })}>{copy.manageUnitCatalog}</Link>
      </div>
    </section>
  )
}

export function PrintStockLabel({ productId, unit, label }: { productId: string; unit: string; label: string }) {
  return <Link className={buttonVariants({ variant: 'outline', size: 'sm' })}
    target="_blank" rel="noopener noreferrer" prefetch={false}
    href={`/stock/products/${productId}/label?unit=${unit}`}>{label}</Link>
}
