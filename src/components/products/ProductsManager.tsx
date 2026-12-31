'use client'

import { Search } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { type RefObject, useMemo, useRef, useState } from 'react'

import { ProductEditorDialog } from '@/components/products/ProductEditorDialog'
import { ProductNameCell } from '@/components/products/ProductNameCell'
import { ProductPriceCells } from '@/components/products/ProductPriceCells'
import { ProductRowActions } from '@/components/products/ProductRowActions'
import { ProductCategorySelect } from '@/components/products/ProductCategorySelect'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableEmpty,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import {
  localizedName,
  normalizedTranslations,
  type MarketProfile,
  type SecondaryLanguage,
} from '@/lib/market'
import type { ProductSummary } from '@/lib/pos-types'
import { allCategories, productCategoryId, uncategorized, type ProductCategorySummary } from '@/lib/product-categories'
import type { ProductBuyingEstimates } from '@/lib/product-pricing'
import { indexProducts, searchProducts } from '@/lib/product-search'
import type { StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'

export function ProductsManager({
  buyingEstimates,
  defaultPriceIncludesVat,
  dictionary,
  products,
  market,
  numberLocale,
  secondaryLanguage,
  autoTranslateProducts,
  stockUnitDefinitions,
  categories,
}: {
  buyingEstimates: ProductBuyingEstimates
  defaultPriceIncludesVat: boolean
  dictionary: Dictionary
  products: ProductSummary[]
  market: MarketProfile
  numberLocale: string
  secondaryLanguage: SecondaryLanguage
  autoTranslateProducts: boolean
  stockUnitDefinitions: StockUnitDefinitionSummary[]
  categories: ProductCategorySummary[]
}) {
  const params = useSearchParams()
  const search = params.get('q') ?? ''
  const showInactive = params.get('inactive') === '1'
  const categoryId = params.get('category') ?? allCategories
  const category = categoryId === uncategorized || categories.some(({ id }) => id === categoryId)
    ? categoryId : allCategories
  const [editing, setEditing] = useState<ProductSummary | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const formReturnFocus = useRef<RefObject<HTMLButtonElement | null>>(addButton)
  const visibleProducts = useMemo(() => showInactive ? products : products.filter(({ active }) => active), [products, showInactive])
  const index = useMemo(() => indexProducts(visibleProducts), [visibleProducts])
  const { matches, suggestions } = useMemo(() => searchProducts(index.entries, search, category, 'catalog'), [index, search, category])
  const hasFilters = search.trim() || category !== allCategories

  function updateFilters(query: string, selected: string, includeInactive = showInactive) {
    const next = new URLSearchParams(params)
    if (includeInactive) next.set('inactive', '1')
    else next.delete('inactive')
    next.delete('page')
    if (query) next.set('q', query)
    else next.delete('q')
    if (selected !== allCategories) next.set('category', selected)
    else next.delete('category')
    window.history.replaceState(null, '', '/products' + (next.size ? '?' + next : ''))
  }

  function openForm(product: ProductSummary | null, focus = addButton) {
    formReturnFocus.current = focus
    setEditing(product)
    setDialogOpen(true)
  }

  return (
    <section className="rounded-lg border bg-background">
      <div className="flex flex-col gap-3 border-b p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label={dictionary.search}
            className="pl-8"
            onChange={(event) => updateFilters(event.target.value, category)}
            placeholder={dictionary.productSearch.placeholder}
            type="search"
            value={search}
          />
        </div>
        <div className="w-full sm:max-w-48">
          <ProductCategorySelect categories={categories} dictionary={dictionary} value={category}
            onChange={(selected) => updateFilters(search, selected)} filter />
        </div>
        {hasFilters && <p role="status" className="text-sm text-muted-foreground">
          {suggestions && `${dictionary.productSearch.suggestions} · `}
          {dictionary.productOverview.matching
            .replace('{count}', matches.length.toLocaleString(numberLocale))
            .replace('{total}', visibleProducts.length.toLocaleString(numberLocale))}
        </p>}
        {hasFilters && <Button variant="outline" onClick={() => updateFilters('', allCategories)}>
          {dictionary.productSearch.clearFilters}
        </Button>}
        <Button variant="outline" aria-pressed={showInactive} onClick={() => updateFilters(search, category, !showInactive)}>
          {showInactive ? dictionary.hideInactive : dictionary.showInactive}
        </Button>
        <Button ref={addButton} variant="add" size="lg" onClick={() => openForm(null)}>
          {dictionary.addProduct}
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-12 text-center" aria-label={dictionary.productOverview.rowNumber}>#</TableHead>
            <TableHead>{dictionary.nameEnglish}</TableHead>
            {secondaryLanguage !== 'none' && (
              <TableHead>{dictionary.secondaryProductLanguage}</TableHead>
            )}
            <TableHead>{dictionary.sku}</TableHead>
            <TableHead>{dictionary.productCategories.category}</TableHead>
            <TableHead>{dictionary.stock.sellingPrice}</TableHead>
            <TableHead>{dictionary.productDetails.buyingCost}</TableHead>
            <TableHead className="w-14 text-center">{dictionary.status}</TableHead>
            <TableHead className="text-right">{dictionary.actions}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {matches.map(({ product }, index) => {
            const translatedName = localizedName(
              normalizedTranslations(product.translations, { ar: product.nameArabic, bn: product.nameBangla }),
              secondaryLanguage,
            )
            return <TableRow key={product.id}>
              <TableCell className="text-center tabular-nums text-muted-foreground">{(index + 1).toLocaleString(numberLocale)}</TableCell>
              <ProductNameCell product={product} dictionary={dictionary} numberLocale={numberLocale} />
              {secondaryLanguage !== 'none' && (
                <TableCell dir={secondaryLanguage === 'ar' ? 'rtl' : undefined}>
                  <span className="block max-w-48 truncate" title={translatedName ?? undefined}>{translatedName || '—'}</span>
                </TableCell>
              )}
              <TableCell><span className="block max-w-36 truncate" title={product.sku ?? undefined}>{product.sku || '—'}</span></TableCell>
              <TableCell className="text-muted-foreground">
                {categories.find(({ id }) => id === productCategoryId(product.category))?.name ?? dictionary.productCategories.uncategorized}
              </TableCell>
              <ProductPriceCells product={product} estimates={buyingEstimates[product.id]} market={market} dictionary={dictionary} />
              <TableCell className="text-center">
                <span className="inline-flex size-6 items-center justify-center" title={product.active ? dictionary.active : dictionary.inactive}>
                  <span aria-hidden="true" className={`size-2.5 rounded-full ${product.active ? 'bg-success' : 'bg-destructive'}`} />
                  <span className="sr-only">{product.active ? dictionary.active : dictionary.inactive}</span>
                </span>
              </TableCell>
              <TableCell>
                <ProductRowActions product={product} dictionary={dictionary} onEdit={openForm} />
              </TableCell>
            </TableRow>
          })}
          {matches.length === 0 && (
            <TableEmpty colSpan={secondaryLanguage === 'none' ? 8 : 9}>{dictionary.noProducts}</TableEmpty>
          )}
        </TableBody>
      </Table>

      <ProductEditorDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        returnFocus={() => formReturnFocus.current.current}
        defaultPriceIncludesVat={defaultPriceIncludesVat}
        dictionary={dictionary}
        market={market}
        secondaryLanguage={secondaryLanguage}
        autoTranslateProducts={autoTranslateProducts}
        product={editing}
        stockUnitDefinitions={stockUnitDefinitions}
        categories={categories}
      />
    </section>
  )
}
