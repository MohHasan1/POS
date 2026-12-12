'use client'

import { Barcode, ChartNoAxesCombined, PackagePlus, Pencil, Plus, Search, Tag } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { setProductActiveAction } from '@/actions/products'
import { ProductEditorDialog } from '@/components/products/ProductEditorDialog'
import { ProductPriceCells } from '@/components/products/ProductPriceCells'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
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
import type { ProductBuyingEstimates } from '@/lib/product-pricing'
import { stockRestockHref } from '@/lib/stock'
import type { StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'

export function ProductsManager({
  buyingEstimates,
  defaultPriceIncludesVat,
  dictionary,
  products,
  market,
  secondaryLanguage,
  autoTranslateProducts,
  stockUnitDefinitions,
}: {
  buyingEstimates: ProductBuyingEstimates
  defaultPriceIncludesVat: boolean
  dictionary: Dictionary
  products: ProductSummary[]
  market: MarketProfile
  secondaryLanguage: SecondaryLanguage
  autoTranslateProducts: boolean
  stockUnitDefinitions: StockUnitDefinitionSummary[]
}) {
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<ProductSummary | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [actionError, setActionError] = useState('')
  const [pending, startTransition] = useTransition()
  const query = search.trim().toLocaleLowerCase()
  const filtered = products.filter((product) =>
    [product.nameEnglish, product.nameBangla, product.nameArabic, product.sku]
      .filter(Boolean)
      .some((value) => value!.toLocaleLowerCase().includes(query)),
  )

  function openForm(product: ProductSummary | null) {
    setEditing(product)
    setDialogOpen(true)
  }

  function toggleActive(product: ProductSummary) {
    setActionError('')
    startTransition(async () => {
      const result = await setProductActiveAction(product.id, !product.active)
      if (!result.ok) setActionError(result.error)
      else router.refresh()
    })
  }

  return (
    <section className="rounded-lg border bg-background">
      <div className="flex flex-col gap-3 border-b p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label={dictionary.search}
            className="pl-8"
            onChange={(event) => setSearch(event.target.value)}
            placeholder={dictionary.searchProducts}
            type="search"
            value={search}
          />
        </div>
        <Button onClick={() => openForm(null)}>
          <Plus aria-hidden="true" />
          {dictionary.addProduct}
        </Button>
      </div>
      {actionError && (
        <p className="border-b p-3 text-sm text-destructive" role="alert">
          {actionError}
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{dictionary.nameEnglish}</TableHead>
            {secondaryLanguage !== 'none' && (
              <TableHead>{dictionary.secondaryProductLanguage}</TableHead>
            )}
            <TableHead>{dictionary.sku}</TableHead>
            <TableHead>{dictionary.stock.sellingPrice}</TableHead>
            <TableHead>{dictionary.productDetails.buyingCost}</TableHead>
            {market.taxMode === 'saudiVat' && <TableHead>{dictionary.vatCategory}</TableHead>}
            <TableHead>{dictionary.status}</TableHead>
            <TableHead className="text-right">{dictionary.actions}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.map((product) => (
            <TableRow key={product.id}>
              <TableCell>
                <Link href={`/products/${encodeURIComponent(product.id)}`} prefetch={false} className="font-medium hover:underline">
                  {product.nameEnglish}
                </Link>
              </TableCell>
              {secondaryLanguage !== 'none' && (
                <TableCell dir={secondaryLanguage === 'ar' ? 'rtl' : undefined}>
                  {localizedName(
                    normalizedTranslations(product.translations, {
                      ar: product.nameArabic,
                      bn: product.nameBangla,
                    }),
                    secondaryLanguage,
                  ) || '—'}
                </TableCell>
              )}
              <TableCell>{product.sku || '—'}</TableCell>
              <ProductPriceCells product={product} estimates={buyingEstimates[product.id]} market={market} dictionary={dictionary} />
              {market.taxMode === 'saudiVat' && (
                <TableCell>
                  {product.vatCategory === 'standard'
                    ? '15%'
                    : product.vatCategory === 'zero'
                      ? '0%'
                      : dictionary.exempt}
                </TableCell>
              )}
              <TableCell>
                <Badge variant={product.active ? 'secondary' : 'outline'}>
                  {product.active ? dictionary.active : dictionary.inactive}
                </Badge>
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <Link className={buttonVariants({ size: 'sm', variant: 'outline' })}
                    href={`/products/${encodeURIComponent(product.id)}`} prefetch={false}>
                    <ChartNoAxesCombined aria-hidden="true" />{dictionary.productDetails.stats}
                  </Link>
                  {product.active && product.trackStock && (
                    <Link className={buttonVariants({ size: 'sm', variant: 'outline' })} href={stockRestockHref(product.id)}>
                      <PackagePlus />{dictionary.stock.restock}
                    </Link>
                  )}
                  <Link className={buttonVariants({ size: 'sm', variant: 'outline' })} href={`/stock/products/${product.id}`}>
                    {product.trackStock ? <Tag aria-hidden="true" /> : <Barcode aria-hidden="true" />}
                    {dictionary.stock.settings}
                  </Link>
                  <Button size="sm" variant="ghost" onClick={() => openForm(product)}>
                    <Pencil aria-hidden="true" />
                    {dictionary.edit}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => toggleActive(product)}
                  >
                    {product.active ? dictionary.deactivate : dictionary.activate}
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
          {filtered.length === 0 && (
            <TableRow>
              <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                {dictionary.noProducts}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      <ProductEditorDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        defaultPriceIncludesVat={defaultPriceIncludesVat}
        dictionary={dictionary}
        market={market}
        secondaryLanguage={secondaryLanguage}
        autoTranslateProducts={autoTranslateProducts}
        product={editing}
        stockUnitDefinitions={stockUnitDefinitions}
      />
    </section>
  )
}
