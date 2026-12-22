'use client'

import { useState } from 'react'

import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Dictionary } from '@/lib/localization'
import { allCategories, uncategorized, type ProductCategorySummary } from '@/lib/product-categories'

export function ProductCategorySelect({ categories, dictionary, value, onChange, filter = false, name, id }: {
  categories: ProductCategorySummary[]
  dictionary: Dictionary
  value: string
  onChange: (value: string) => void
  filter?: boolean
  name?: string
  id?: string
}) {
  const copy = dictionary.productCategories
  const options = [
    ...(filter ? [{ value: allCategories, label: copy.all }] : []),
    { value: uncategorized, label: copy.uncategorized },
    ...categories.filter((category) => filter || !category.archived || category.id === value)
      .map(({ id, name, archived }) => ({ value: id, label: archived ? `${name} · ${dictionary.inactive}` : name })),
  ]
  return (
    <Select name={name} value={value} onValueChange={(next) => onChange(next ?? (filter ? allCategories : uncategorized))} items={options}>
      <SelectTrigger id={id} aria-label={copy.category} className="w-full">
        <SelectValue>{options.find((option) => option.value === value)?.label ?? copy.uncategorized}</SelectValue>
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false}>
        {options.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

export function ProductCategoryField({ categories, dictionary, defaultCategory }: {
  categories: ProductCategorySummary[]
  dictionary: Dictionary
  defaultCategory?: string
}) {
  const [value, setValue] = useState(defaultCategory ?? uncategorized)
  return (
    <div className="space-y-1.5">
      <Label htmlFor="product-category">{dictionary.productCategories.category}</Label>
      <ProductCategorySelect id="product-category" name="category" categories={categories}
        dictionary={dictionary} value={value} onChange={setValue} />
    </div>
  )
}
