'use client'

import { Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Combobox, ComboboxContent, ComboboxInput, ComboboxInputGroup, ComboboxItem, ComboboxTrigger } from '@/components/ui/combobox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, formatMoney } from '@/lib/money'
import type { Product } from '@/payload-types'

export type MoneyProductRow = { productId: string; quantity: string; unitPrice: string }

export function readMoneyProductRow(row: MoneyProductRow, market: MarketProfile) {
  const quantityMilliunits = Math.round(Number(row.quantity) * 1000)
  const unitPriceMinor = decimalToMinor(row.unitPrice, market)
  if (!row.productId || !Number.isSafeInteger(quantityMilliunits) || quantityMilliunits < 1 || unitPriceMinor === null || unitPriceMinor < 0) {
    return null
  }
  return {
    productId: row.productId,
    quantityMilliunits,
    unitPriceMinor,
    totalMinor: Math.round(quantityMilliunits * unitPriceMinor / 1000),
  }
}

function secondaryProductName(product: Product, market: MarketProfile) {
  return market.documentLanguage === 'bn' ? product.nameBangla : product.nameArabic
}

export function MoneyProductFields({ dictionary, market, products, rows, totalMinor, onAdd, onRemove, onUpdate }: {
  dictionary: Dictionary
  market: MarketProfile
  products: Product[]
  rows: MoneyProductRow[]
  totalMinor: number
  onAdd: (product: Product) => void
  onRemove: (productId: string) => void
  onUpdate: (productId: string, patch: Partial<Pick<MoneyProductRow, 'quantity' | 'unitPrice'>>) => void
}) {
  const [productSearch, setProductSearch] = useState('')
  const selected = new Set(rows.map(({ productId }) => productId))
  const availableProducts = products.filter(({ active, id }) => active && !selected.has(id))

  function selectProduct(product: Product) {
    onAdd(product)
    setProductSearch('')
  }

  return (
    <div className="space-y-3 rounded-lg bg-muted/40 p-3 sm:col-span-2">
      <Label htmlFor="money-product-search">{dictionary.productsAndQuantities}</Label>
      <Combobox
        items={availableProducts}
        value={null}
        inputValue={productSearch}
        itemToStringLabel={(product: Product) => product.nameEnglish}
        filter={(product: Product, query) => {
          const normalized = query.trim().toLocaleLowerCase()
          return !normalized || [product.nameEnglish, product.nameBangla, product.nameArabic, product.sku]
            .filter(Boolean)
            .some((value) => value!.toLocaleLowerCase().includes(normalized))
        }}
        onInputValueChange={(value) => setProductSearch(value)}
        onValueChange={(product: Product | null) => product && selectProduct(product)}
      >
        <ComboboxInputGroup>
          <ComboboxInput id="money-product-search" placeholder={dictionary.searchProducts} />
          <ComboboxTrigger aria-label={dictionary.selectProduct} />
        </ComboboxInputGroup>
        <ComboboxContent emptyText={dictionary.noProducts}>
          {(product: Product) => {
            const secondaryName = secondaryProductName(product, market)
            return <ComboboxItem key={product.id} value={product}>
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{product.nameEnglish}</span>{secondaryName && <span className="block truncate text-xs text-muted-foreground">{secondaryName}</span>}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatMoney(product.unitCostMinor ?? 0, market, market.locale)}</span>
            </ComboboxItem>
          }}
        </ComboboxContent>
      </Combobox>
      {rows.map((row) => {
        const product = products.find(({ id }) => id === row.productId)
        const secondaryName = product ? secondaryProductName(product, market) : undefined
        const lineTotalMinor = readMoneyProductRow(row, market)?.totalMinor ?? 0
        return <div key={row.productId} className="grid items-end gap-2 rounded-lg bg-background p-2 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_8rem_auto]">
          <div className="min-w-0 self-center"><p className="truncate text-sm font-medium">{product?.nameEnglish || dictionary.selectProduct}</p>{secondaryName && <p className="truncate text-xs text-muted-foreground">{secondaryName}</p>}</div>
          <div className="space-y-1"><Label className="text-xs" htmlFor={`money-product-quantity-${row.productId}`}>{dictionary.quantity}</Label><Input id={`money-product-quantity-${row.productId}`} inputMode="decimal" value={row.quantity} onChange={(event) => onUpdate(row.productId, { quantity: event.target.value })} /></div>
          <div className="space-y-1"><Label className="text-xs" htmlFor={`money-product-price-${row.productId}`}>{dictionary.price}</Label><Input id={`money-product-price-${row.productId}`} inputMode="decimal" value={row.unitPrice} onChange={(event) => onUpdate(row.productId, { unitPrice: event.target.value })} /></div>
          <div className="self-center text-right"><p className="text-xs text-muted-foreground">{dictionary.total}</p><p className="text-sm font-semibold tabular-nums">{formatMoney(lineTotalMinor, market, market.locale)}</p></div>
          <Button type="button" variant="destructive-subtle" size="icon" title={dictionary.remove} aria-label={dictionary.remove}
            onClick={() => onRemove(row.productId)}><Trash2 aria-hidden="true" /></Button>
        </div>
      })}
      {rows.length > 0 && <div className="flex items-center justify-between rounded-lg bg-background px-3 py-2"><span className="text-sm font-medium">{dictionary.total}</span><strong className="tabular-nums">{formatMoney(totalMinor, market, market.locale)}</strong></div>}
    </div>
  )
}
