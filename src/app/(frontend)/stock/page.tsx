import type { Metadata } from 'next'
import Link from 'next/link'

import { PageHeader } from '@/components/layout/PageHeader'
import { StockCountDialog } from '@/components/stock/StockCountDialog'
import { StockFilter } from '@/components/stock/StockFilter'
import { StockNavigation, StockPagination } from '@/components/stock/StockNavigation'
import { StockThresholdDialog } from '@/components/stock/StockThresholdDialog'
import { StockUnitEquivalents } from '@/components/stock/StockUnitEquivalents'
import { Badge } from '@/components/ui/badge'
import { NavigationButtonLink, buttonVariants } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { getDictionary } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { requirePosAccess } from '@/lib/require-pos-access'
import { stockLevel, stockUnits } from '@/lib/stock'
import { stockHref, stockQuery } from '@/lib/stock-query'
import { getProductBuyingEstimates } from '@/services/product-pricing'
import { getProducts } from '@/services/products'
import { getProductCategories } from '@/services/product-categories'
import { allCategories, productCategoryId, uncategorized } from '@/lib/product-categories'
import { getMarketContext } from '@/services/settings'

export const metadata: Metadata = { title: 'Stock' }

export default async function StockPage({ searchParams }: {
  searchParams: Promise<{ q?: string; level?: string; page?: string; category?: string; inactive?: string }>
}) {
  const params = await searchParams
  await requirePosAccess('/stock', params)
  const [{ dictionary, locale }, { profile }, products, categories] = await Promise.all([
    getDictionary(), getMarketContext(), getProducts(true), getProductCategories(),
  ])
  const filter = stockQuery(params)
  const copy = dictionary.stock
  const query = filter.search.toLocaleLowerCase()
  const tracked = products.filter(({ trackStock }) => trackStock)
  const matching = tracked.filter((product) =>
    (filter.showInactive || product.active) &&
    (filter.category === allCategories || (productCategoryId(product.category) ?? uncategorized) === filter.category) &&
    (filter.level === 'allStock' || stockLevel(product) === filter.level) &&
    (!query || [product.nameEnglish, product.nameBangla, product.nameArabic, product.sku,
      ...stockUnits(product).flatMap(({ code, externalCode }) => [code, externalCode])]
      .some((value) => value?.toLocaleLowerCase().includes(query))))
  const pageSize = 20
  const total = Math.max(1, Math.ceil(matching.length / pageSize))
  const page = Math.min(filter.page, total)
  const rows = matching.slice((page - 1) * pageSize, page * pageSize)
  const estimates = await getProductBuyingEstimates(rows)
  const numberLocale = marketLocale(profile, locale)
  const pieces = new Intl.NumberFormat(numberLocale)
  return (
    <div className="space-y-4">
      <PageHeader
        title={copy.title}
        description={copy.description}
        navigation={
          <NavigationButtonLink href="/stock/restock">{copy.restock}</NavigationButtonLink>
        }
      />
      <StockNavigation dictionary={dictionary} active="stock" />
      <StockFilter key={filter.search + ':' + filter.level + ':' + filter.category} path="/stock" dictionary={dictionary}
        search={filter.search} level={filter.level} categories={categories} category={filter.category}
        showInactive={filter.showInactive} />
      {rows.length ? (
        <Table>
          <TableHeader><TableRow>
            <TableHead className="w-12 text-center" aria-label={dictionary.productOverview.rowNumber}>#</TableHead>
            <TableHead>{dictionary.products}</TableHead><TableHead>SKU</TableHead>
            <TableHead>{dictionary.productCategories.category}</TableHead>
            <TableHead className="text-right">{copy.onHand} ({copy.pieces})</TableHead>
            <TableHead className="text-right">{copy.minimumStock} ({copy.pieces})</TableHead>
            <TableHead>{dictionary.status}</TableHead><TableHead className="text-right">{dictionary.actions}</TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.map((product, index) => {
            const level = stockLevel(product)
            return (
              <TableRow key={product.id}>
                <TableCell className="text-center tabular-nums text-muted-foreground">{pieces.format((page - 1) * pageSize + index + 1)}</TableCell>
                <TableCell>
                  <Link className="font-medium underline underline-offset-4" href={`/stock/products/${product.id}`}>{product.nameEnglish}</Link>
                  {!product.active && <p className="text-xs text-muted-foreground">{dictionary.inactive}</p>}
                </TableCell>
                <TableCell className="text-muted-foreground">{product.sku || '—'}</TableCell>
                <TableCell className="text-muted-foreground">{categories.find(({ id }) => id === productCategoryId(product.category))?.name ?? dictionary.productCategories.uncategorized}</TableCell>
                <TableCell className="text-right">
                  <span className="font-semibold tabular-nums">{pieces.format(product.stockOnHand ?? 0)}</span>
                  <StockUnitEquivalents product={product} dictionary={dictionary} locale={numberLocale} />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {product.lowStockThreshold == null ? '—' : pieces.format(product.lowStockThreshold)}
                </TableCell>
                <TableCell>
                  <Badge variant={level === 'inStock' ? 'success' : level === 'low' ? 'warning' : 'destructive'}>
                    {copy[level]}
                  </Badge>
                </TableCell>
                <TableCell>
                  {product.active && <div className="flex flex-wrap justify-end gap-2">
                    <StockThresholdDialog dictionary={dictionary} productId={product.id}
                      productName={product.nameEnglish} minimum={product.lowStockThreshold} />
                    <StockCountDialog dictionary={dictionary} market={profile} numberLocale={numberLocale}
                      product={product} estimates={estimates[product.id] ?? {}} />
                  </div>}
                </TableCell>
              </TableRow>
            )
          })}</TableBody>
        </Table>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted/30 p-4 text-sm text-muted-foreground">
          {copy.empty}
          {!tracked.length && <Link href="/products" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{dictionary.products}</Link>}
        </div>
      )}
      <StockPagination dictionary={dictionary} page={page} total={total} href={(value) => stockHref('/stock', { ...filter, page: value })} />
    </div>
  )
}
