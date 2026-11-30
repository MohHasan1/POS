'use client'

import { useState } from 'react'

import { Combobox, ComboboxContent, ComboboxInput, ComboboxInputGroup, ComboboxItem, ComboboxTrigger } from '@/components/ui/combobox'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import { stockUnits } from '@/lib/stock'
import type { Product } from '@/payload-types'

export type PurchaseChoice = {
  key: string
  product: Product
  unit: ReturnType<typeof stockUnits>[number]
}

export function StockPurchasePicker({ dictionary, choices, onAdd }: {
  dictionary: Dictionary; choices: PurchaseChoice[]; onAdd: (choice: PurchaseChoice) => void
}) {
  const [query, setQuery] = useState('')
  const display = (choice: PurchaseChoice) => choice.product.nameEnglish + ' · ' + choice.unit.name
  function select(choice: PurchaseChoice) {
    onAdd(choice)
    setQuery('')
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor="restock-product">{dictionary.stock.selectProduct}</Label>
      <Combobox items={choices} value={null} inputValue={query} onInputValueChange={setQuery}
        openOnInputClick itemToStringLabel={display}
        filter={(choice: PurchaseChoice, input) =>
          [display(choice), choice.product.sku, choice.product.nameBangla, choice.product.nameArabic, choice.unit.code, choice.unit.externalCode]
            .some((value) => value?.toUpperCase().includes(input.trim().toUpperCase()))}
        onValueChange={(choice: PurchaseChoice | null) => choice && select(choice)}>
        <ComboboxInputGroup className="max-w-lg">
          <ComboboxInput id="restock-product" placeholder={dictionary.stock.scanSearch} onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            const code = query.trim().toUpperCase()
            const match = choices.find(({ unit }) => unit.code === code || unit.externalCode === code)
            if (match) {
              event.preventDefault()
              select(match)
            }
          }} />
          <ComboboxTrigger aria-label={dictionary.stock.showProductOptions} />
        </ComboboxInputGroup>
        <ComboboxContent emptyText={dictionary.noProducts}>
          {(choice: PurchaseChoice) => <ComboboxItem key={choice.key} value={choice}>
            <span className="min-w-0">{display(choice)}{choice.product.sku && <span className="block truncate text-xs text-muted-foreground">{choice.product.sku}</span>}</span>
          </ComboboxItem>}
        </ComboboxContent>
      </Combobox>
    </div>
  )
}
