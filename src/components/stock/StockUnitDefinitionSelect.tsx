'use client'

import { useId } from 'react'

import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Dictionary } from '@/lib/localization'
import { pieceDefinition, type StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'

export function stockUnitDefinitionName(unit: StockUnitDefinitionSummary, dictionary: Dictionary) {
  return unit.id === pieceDefinition.id ? dictionary.stock.piece : unit.name
}

export function StockUnitDefinitionSelect({ dictionary, units, label, value, onChange, addAction = false }: {
  dictionary: Dictionary
  units: StockUnitDefinitionSummary[]
  label: string
  value: string | null
  onChange: (id: string) => void
  addAction?: boolean
}) {
  const id = useId()
  const items = units.map((unit) => ({
    value: unit.id,
    label: `${stockUnitDefinitionName(unit, dictionary)} (${unit.pieces} ${dictionary.stock.pieces.toLocaleLowerCase()})`,
  }))

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select items={items} value={value} disabled={!items.length} onValueChange={(selected) => {
        if (selected) onChange(selected)
      }}>
        <SelectTrigger className="w-full" id={id} variant={addAction ? 'add' : 'default'}>
          <SelectValue placeholder={items.length ? dictionary.stock.chooseSavedUnit : dictionary.stock.noAvailableUnits} />
        </SelectTrigger>
        <SelectContent align="start" alignItemWithTrigger={false}>
          {items.map(({ label, value }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}
