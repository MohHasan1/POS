'use client'

import { useId } from 'react'

import { StockUnitDefinitionSelect, stockUnitDefinitionName } from '@/components/stock/StockUnitDefinitionSelect'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import { pieceDefinition, stockPricePerUnit, type StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'

export function ProductSellingPriceFields({ currencyCode, defaultPrice, dictionary, stockUnit }: {
  currencyCode: string
  defaultPrice?: string
  dictionary: Dictionary
  stockUnit?: {
    definitions: StockUnitDefinitionSummary[]
    selectedId: string
    onChange: (id: string) => void
  }
}) {
  const priceId = useId()
  const unit = stockUnit?.definitions.find(({ id }) => id === stockUnit.selectedId)
  const label = unit
    ? stockPricePerUnit(dictionary.stock.sellingPrice, stockUnitDefinitionName(unit, dictionary), dictionary)
    : dictionary.stock.sellingPrice

  return (
    <div className={stockUnit ? 'grid items-end gap-3 sm:grid-cols-2' : 'max-w-xs'}>
      {stockUnit && (
        <StockUnitDefinitionSelect dictionary={dictionary} units={stockUnit.definitions}
          label={dictionary.stock.unit} value={stockUnit.selectedId} onChange={stockUnit.onChange} />
      )}
      <div className="space-y-1.5">
        <Label htmlFor={priceId}>
          <span>
            {label} ({currencyCode}){' '}
            <span className="text-destructive" aria-hidden="true">*</span>
          </span>
        </Label>
        <Input key={stockUnit?.selectedId ?? pieceDefinition.id} id={priceId} name="price"
          inputMode="decimal" defaultValue={defaultPrice} required />
      </div>
    </div>
  )
}
