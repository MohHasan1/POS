import { Search } from 'lucide-react'
import { useMemo, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { allCategories, uncategorized, type ProductCategorySummary } from '@/lib/product-categories'
import { indexProducts, searchProducts } from '@/lib/product-search'
import type { ProductSummary } from '@/lib/pos-types'
import { CheckoutCategoryTabs } from './CheckoutCategoryTabs'
import { CheckoutProductList } from './CheckoutProductList'

type CheckoutCatalogProps = Omit<ComponentProps<typeof CheckoutProductList>, 'entries'> & {
  products: ProductSummary[]
  categories: ProductCategorySummary[]
  children: ReactNode
}

export function CheckoutCatalog({ products, categories, children, ...listProps }: CheckoutCatalogProps) {
  const { dictionary, onAdd, moneyLocale } = listProps
  const copy = dictionary.productSearch
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState(allCategories)
  const [hint, setHint] = useState('')
  const index = useMemo(() => indexProducts(products.filter(({ active }) => active)), [products])
  const sellable = useMemo(() => index.entries.filter(({ units }) => units.length), [index])
  const options = useMemo(() => {
    const populated = new Set(sellable.map((entry) => entry.category))
    const visible = categories.filter(({ id, archived }) => !archived && populated.has(id))
    return populated.has(uncategorized)
      ? [...visible, { id: uncategorized, name: dictionary.productCategories.uncategorized }]
      : visible
  }, [categories, sellable, dictionary])
  const selected = options.some(({ id }) => id === category) ? category : allCategories
  const results = useMemo(() => searchProducts(sellable, search, selected), [sellable, search, selected])
  const filtered = search.trim() || selected !== allCategories

  function handleEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || !search.trim()) return
    event.preventDefault()
    if (event.repeat) return
    const scan = index.barcodes.get(search.trim().toUpperCase())
    if (scan) {
      onAdd(scan.product, scan.unit)
    } else {
      const [match] = results.matches
      if (!match || results.suggestions) return
      if (!results.canAdd) return setHint(copy.chooseProduct)
      if (match.units.length !== 1) return setHint(copy.chooseUnit)
      onAdd(match.product, match.units[0])
    }
    setSearch('')
    setHint('')
  }

  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card lg:h-full">
      <div className="space-y-2 border-b p-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input className="h-10 pl-8" type="search" placeholder={copy.placeholder} aria-label={copy.placeholder}
              autoComplete="off" value={search} onChange={(event) => { setSearch(event.target.value); setHint('') }}
              onKeyDown={handleEnter} />
          </div>
          {children}
        </div>
        {options.length > 0 && <CheckoutCategoryTabs options={options} value={selected} dictionary={dictionary}
          onChange={(id) => { setCategory(id); setHint('') }} />}
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <p role="status">
            {results.suggestions ? copy.suggestions : dictionary.productsAvailable.replace('{count}', results.matches.length.toLocaleString(moneyLocale))}
            {hint && <span className="ml-2 font-medium text-foreground">{hint}</span>}
          </p>
          {filtered && !results.matches.length && <Button size="sm" variant="outline"
            onClick={() => { setSearch(''); setCategory(allCategories); setHint('') }}>
            {copy.clearFilters}
          </Button>}
        </div>
      </div>
      <CheckoutProductList {...listProps} entries={results.matches} />
    </section>
  )
}
