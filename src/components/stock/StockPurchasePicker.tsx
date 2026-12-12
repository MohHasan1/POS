'use client'

import { useState } from 'react'

import { Combobox, ComboboxContent, ComboboxInput, ComboboxInputGroup, ComboboxItem, ComboboxTrigger } from '@/components/ui/combobox'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { ProductSummary } from '@/lib/pos-types'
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
  return (
    <div className="space-y-1.5">
      <Label htmlFor="restock-product">{dictionary.stock.selectProduct}</Label>
      <Combobox items={options} value={null} inputValue={query} onInputValueChange={setQuery}
        openOnInputClick itemToStringLabel={({ product }: PurchaseProduct) => product.nameEnglish}
        filter={({ product, choices }: PurchaseProduct, input) => {
          const search = input.trim().toUpperCase()
          return [product.nameEnglish, product.sku, product.nameBangla, product.nameArabic,
            ...choices.flatMap(({ unit }) => [unit.code, unit.externalCode])]
            .some((value) => value?.toUpperCase().includes(search))
        }}
        onValueChange={(option: PurchaseProduct | null) => {
          if (!option) return
          onSelect(option)
          setQuery('')
        }}>
        <ComboboxInputGroup className="max-w-lg">
          <ComboboxInput id="restock-product" placeholder={dictionary.stock.scanSearch} onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            const code = query.trim().toUpperCase()
            const match = options.flatMap(({ choices }) => choices).find(({ unit }) => unit.code === code || unit.externalCode === code)
            if (match) {
              event.preventDefault()
              onScan(match)
              setQuery('')
            }
          }} />
          <ComboboxTrigger aria-label={dictionary.stock.showProductOptions} />
        </ComboboxInputGroup>
        <ComboboxContent emptyText={dictionary.noProducts}>
          {(option: PurchaseProduct) => <ComboboxItem key={option.product.id} value={option}>
            <span className="min-w-0">{option.product.nameEnglish}{option.product.sku && <span className="block truncate text-xs text-muted-foreground">{option.product.sku}</span>}</span>
          </ComboboxItem>}
        </ComboboxContent>
      </Combobox>
    </div>
  )
}
