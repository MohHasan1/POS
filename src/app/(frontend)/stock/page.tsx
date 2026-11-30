import type { Metadata } from 'next'
import Link from 'next/link'
import { PackagePlus } from 'lucide-react'

import { StockCountDialog } from '@/components/stock/StockCountDialog'
import { StockFilter } from '@/components/stock/StockFilter'
import { StockNavigation, StockPagination } from '@/components/stock/StockNavigation'
import { StockUnitEquivalents } from '@/components/stock/StockUnitEquivalents'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { getDictionary } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { requirePosAccess } from '@/lib/require-pos-access'
import { stockLevel, stockUnits } from '@/lib/stock'
import { stockHref, stockQuery } from '@/lib/stock-query'
import { getProducts } from '@/services/products'
import { getMarketContext } from '@/services/settings'

export const metadata: Metadata = { title: 'Stock' }

export default async function StockPage({ searchParams }: {
  searchParams: Promise<{ q?: string; level?: string; page?: string }>
}) {
  const params = await searchParams
  await requirePosAccess('/stock', params)
  const [{ dictionary, locale }, { profile }, products] = await Promise.all([getDictionary(), getMarketContext(), getProducts(true)])
  const filter = stockQuery(params)
  const copy = dictionary.stock
  const query = filter.search.toLocaleLowerCase()
  const tracked = products.filter(({ trackStock }) => trackStock)
  const matching = tracked.filter((product) =>
    (filter.level === 'allStock' || stockLevel(product) === filter.level) &&
    (!query || [product.nameEnglish, product.nameBangla, product.nameArabic, product.sku,
      ...stockUnits(product).flatMap(({ code, externalCode }) => [code, externalCode])]
      .some((value) => value?.toLocaleLowerCase().includes(query))))
  const pageSize = 20
  const total = Math.max(1, Math.ceil(matching.length / pageSize))
  const page = Math.min(filter.page, total)
  const rows = matching.slice((page - 1) * pageSize, page * pageSize)
  const numberLocale = marketLocale(profile, locale)
  const pieces = new Intl.NumberFormat(numberLocale)
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1><p className="text-sm text-muted-foreground">{copy.description}</p></div>
        <Link href="/stock/restock" className={buttonVariants({ variant: 'success' })}><PackagePlus />{copy.restock}</Link>
      </header>
      <StockNavigation dictionary={dictionary} active="stock" />
      <StockFilter key={filter.search + ':' + filter.level} path="/stock" dictionary={dictionary} search={filter.search} level={filter.level} />
      {rows.length ? (
        <Table>
          <TableHeader><TableRow>
            <TableHead>{dictionary.products}</TableHead><TableHead>SKU</TableHead>
            <TableHead className="text-right">{copy.onHand} ({copy.pieces})</TableHead>
            <TableHead>{dictionary.status}</TableHead><TableHead className="text-right">{dictionary.actions}</TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.map((product) => {
            const level = stockLevel(product)
            return (
              <TableRow key={product.id}>
                <TableCell>
                  <Link className="font-medium hover:underline" href={`/stock/products/${product.id}`}>{product.nameEnglish}</Link>
                  {!product.active && <p className="text-xs text-muted-foreground">{dictionary.inactive}</p>}
                </TableCell>
                <TableCell className="text-muted-foreground">{product.sku || '—'}</TableCell>
                <TableCell className="text-right">
                  <span className="font-semibold tabular-nums">{pieces.format(product.stockOnHand ?? 0)}</span>
                  <StockUnitEquivalents product={product} dictionary={dictionary} locale={numberLocale} />
                </TableCell>
                <TableCell><Badge variant={level === 'negative' ? 'destructive' : level === 'inStock' ? 'secondary' : 'outline'}>{copy[level]}</Badge></TableCell>
                <TableCell className="text-right">{product.active && <StockCountDialog dictionary={dictionary} market={profile} product={product} />}</TableCell>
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
