'use client'

import Link from 'next/link'
import { useState } from 'react'

import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Dictionary } from '@/lib/localization'
import { stockLevels, type StockLevel } from '@/lib/stock'

export function StockFilter({ dictionary, path, search, level, person }: {
  dictionary: Dictionary
  path: string
  search: string
  level?: StockLevel
  person?: string
}) {
  const [selected, setSelected] = useState(level)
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
      <Button type="submit">{dictionary.cashSummary.apply}</Button>
      {(search || (level && level !== 'allStock') || person) &&
        <Link href={path} className={buttonVariants({ variant: 'outline' })}>{dictionary.resetFilters}</Link>}
    </form>
  )
}
