'use client'

import { useMemo, useState } from 'react'

import { Combobox, ComboboxContent, ComboboxInput, ComboboxInputGroup, ComboboxItem, ComboboxTrigger } from '@/components/ui/combobox'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { ProductSummary } from '@/lib/pos-types'
import { indexProducts, searchProducts } from '@/lib/product-search'
import { allCategories } from '@/lib/product-categories'
import { stockUnits } from '@/lib/stock'

export type PurchaseChoice = {
  key: string
  product: ProductSummary
  unit: ReturnType<typeof stockUnits>[number]
}

export type PurchaseProduct = { product: ProductSummary; choices: PurchaseChoice[] }

export function StockPurchasePicker({ dictionary, options, onSelect, onScan }: {
  dictionary: Dictionary
  options: PurchaseProduct[]
  onSelect: (option: PurchaseProduct) => void
  onScan: (choice: PurchaseChoice) => void
}) {
  const [query, setQuery] = useState('')
  const index = useMemo(() => indexProducts(options.map(({ product }) => product), 'buy'), [options])
  const { matches, suggestions } = searchProducts(index.entries, query, allCategories)
  const byProduct = useMemo(() => new Map(options.map((option) => [option.product.id, option])), [options])
  const results = matches.map(({ product }) => byProduct.get(product.id)!)
  const scan = index.barcodes.get(query.trim().toUpperCase())
  const scanned = scan && byProduct.get(scan.product.id)?.choices.find(({ unit }) => unit.key === scan.unit.key)
  return (
    <div className="space-y-1.5">
      <Label htmlFor="restock-product">{dictionary.stock.selectProduct}</Label>
      <Combobox items={results} filter={null} value={null} inputValue={query} onInputValueChange={setQuery}
        openOnInputClick itemToStringLabel={({ product }: PurchaseProduct) => product.nameEnglish}
        onValueChange={(option: PurchaseProduct | null) => {
          if (!option) return
          if (scanned?.product.id === option.product.id) onScan(scanned)
          else onSelect(option)
          setQuery('')
        }}>
        <ComboboxInputGroup className="h-11 w-full">
          <ComboboxInput id="restock-product" placeholder={dictionary.purchaseDetails.searchHint} onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            if (scanned) {
              event.preventDefault()
              onScan(scanned)
              setQuery('')
            }
          }} />
          <ComboboxTrigger aria-label={dictionary.stock.showProductOptions} />
        </ComboboxInputGroup>
        {suggestions && <p className="text-xs text-muted-foreground">{dictionary.purchaseDetails.possibleMatches}</p>}
        <ComboboxContent emptyText={dictionary.noProducts}>
          {(option: PurchaseProduct) => <ComboboxItem key={option.product.id} value={option}>
            <span className="min-w-0 wrap-anywhere">{option.product.nameEnglish}
              <span className="block text-xs text-muted-foreground">
                {[option.product.sku, ...option.choices.map(({ unit }) => unit.name)].filter(Boolean).join(' · ')}
              </span>
            </span>
          </ComboboxItem>}
        </ComboboxContent>
      </Combobox>
    </div>
  )
}
