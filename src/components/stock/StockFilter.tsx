'use client'

import Link from 'next/link'
import { useState } from 'react'

import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ProductCategorySelect } from '@/components/products/ProductCategorySelect'
import { allCategories, type ProductCategorySummary } from '@/lib/product-categories'
import type { Dictionary } from '@/lib/localization'
import { stockLevels, type StockLevel } from '@/lib/stock'
import { stockHref } from '@/lib/stock-query'

export function StockFilter({ dictionary, path, search, level, person, categories, category, showInactive }: {
  dictionary: Dictionary
  path: string
  search: string
  level?: StockLevel
  person?: string
  categories?: ProductCategorySummary[]
  category?: string
  showInactive?: boolean
}) {
  const [selected, setSelected] = useState(level)
  const [selectedCategory, setSelectedCategory] = useState(category ?? allCategories)
  const copy = dictionary.stock
  const label = level ? dictionary.searchProducts : copy.searchPurchases
  return (
    <form action={path} className="flex flex-wrap items-center gap-2">
      {person && <Input type="hidden" name="person" value={person} />}
      <Input type="search" name="q" aria-label={label} placeholder={label} defaultValue={search} className="max-w-sm" />
      {selected && (
        <Select value={selected} onValueChange={(value) => setSelected(value ?? 'allStock')}>
          <Input type="hidden" name="level" value={selected} />
          <SelectTrigger aria-label={copy.allStock}><SelectValue>{copy[selected]}</SelectValue></SelectTrigger>
          <SelectContent>{stockLevels.map((value) => <SelectItem key={value} value={value}>{copy[value]}</SelectItem>)}</SelectContent>
        </Select>
      )}
      {categories && <div className="w-48 max-w-full">
        <ProductCategorySelect name="category" categories={categories} dictionary={dictionary} value={selectedCategory}
          onChange={setSelectedCategory} filter />
      </div>}
      {showInactive && <Input type="hidden" name="inactive" value="1" />}
      <Button type="submit">{dictionary.cashSummary.apply}</Button>
      {showInactive !== undefined && (
        <Link className={buttonVariants({ variant: 'outline' })}
          href={stockHref(path, { search, category, level, showInactive: !showInactive })}>
          {showInactive ? dictionary.hideInactive : dictionary.showInactive}
        </Link>
      )}
      {(search || showInactive || (level && level !== 'allStock') || person || (category && category !== allCategories)) &&
        <Link href={path} className={buttonVariants({ variant: 'outline' })}>{dictionary.resetFilters}</Link>}
    </form>
  )
}
