'use client'

import Link from 'next/link'
import { useState } from 'react'

import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { inventoryLevels, inventorySorts, type InventoryFilter } from '@/lib/inventory-stats'
import type { Dictionary } from '@/lib/localization'
import type { ProductCategorySummary } from '@/lib/product-categories'

import { ProductCategorySelect } from './ProductCategorySelect'

export function InventoryStatsFilters({ dictionary, categories, filter }: {
  dictionary: Dictionary; categories: ProductCategorySummary[]; filter: InventoryFilter
}) {
  const copy = dictionary.inventoryStats
  const [category, setCategory] = useState(filter.category)
  const [level, setLevel] = useState(filter.level)
  const [sort, setSort] = useState(filter.sort)
  const levels = inventoryLevels.map((value) => ({
    value, label: value === 'missingCost' ? copy.missingCost : value === 'untracked' ? copy.untracked : dictionary.stock[value],
  }))
  const sortLabels: Record<InventoryFilter['sort'], string> = {
    cost: copy.sortCost, selling: copy.sortSelling, quantity: copy.sortQuantity, name: copy.sortName, profit: copy.sortProfit,
  }
  return (
    <form action="/products/stats" className="flex flex-wrap items-center gap-2">
      <Input type="search" name="q" aria-label={dictionary.search} placeholder={dictionary.searchProducts}
        defaultValue={filter.search} className="w-full sm:max-w-60" />
      <div className="w-48 max-w-full">
        <ProductCategorySelect dictionary={dictionary} categories={categories} filter name="category" value={category} onChange={setCategory} />
      </div>
      <Select name="level" value={level} onValueChange={(next) => setLevel(next ?? 'allStock')} items={levels}>
        <SelectTrigger aria-label={dictionary.status}><SelectValue>{levels.find(({ value }) => value === level)?.label}</SelectValue></SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {levels.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select name="sort" value={sort} onValueChange={(next) => setSort(next ?? 'cost')}>
        <SelectTrigger aria-label={copy.sort}><SelectValue>{sortLabels[sort]}</SelectValue></SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {inventorySorts.map((value) => <SelectItem key={value} value={value}>{sortLabels[value]}</SelectItem>)}
        </SelectContent>
      </Select>
      <Button type="submit">{dictionary.cashSummary.apply}</Button>
      <Link href="/products/stats" className={buttonVariants({ variant: 'outline' })}>{dictionary.resetFilters}</Link>
    </form>
  )
}
