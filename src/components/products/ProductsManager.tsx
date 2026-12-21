'use client'

import { Barcode, ChartNoAxesCombined, Pencil, Search, Tag } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { setProductActiveAction } from '@/actions/products'
import { ProductEditorDialog } from '@/components/products/ProductEditorDialog'
import { ProductInternalInfoButton } from '@/components/products/ProductInternalInfoButton'
import { ProductPriceCells } from '@/components/products/ProductPriceCells'
import { AddButtonLink, Button, buttonVariants } from '@/components/ui/button'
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
        <Button variant="add" size="lg" onClick={() => openForm(null)}>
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
            <TableHead className="w-14 text-center">{dictionary.status}</TableHead>
            <TableHead className="text-right">{dictionary.actions}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.map((product) => {
            const translatedName = localizedName(
              normalizedTranslations(product.translations, { ar: product.nameArabic, bn: product.nameBangla }),
              secondaryLanguage,
            )
            return <TableRow key={product.id}>
              <TableCell>
                <div className="flex max-w-56 items-center gap-1">
                  <Link href={`/products/${encodeURIComponent(product.id)}`} prefetch={false}
                    title={product.nameEnglish} className="min-w-0 truncate font-medium underline underline-offset-4">
                    {product.nameEnglish}
                  </Link>
                  <ProductInternalInfoButton name={product.nameEnglish} info={product.internalInfo} dictionary={dictionary} />
                </div>
              </TableCell>
              {secondaryLanguage !== 'none' && (
                <TableCell dir={secondaryLanguage === 'ar' ? 'rtl' : undefined}>
                  <span className="block max-w-48 truncate" title={translatedName ?? undefined}>{translatedName || '—'}</span>
                </TableCell>
              )}
              <TableCell><span className="block max-w-36 truncate" title={product.sku ?? undefined}>{product.sku || '—'}</span></TableCell>
              <ProductPriceCells product={product} estimates={buyingEstimates[product.id]} market={market} dictionary={dictionary} />
              <TableCell className="text-center">
                <span className="inline-flex size-6 items-center justify-center" title={product.active ? dictionary.active : dictionary.inactive}>
                  <span aria-hidden="true" className={`size-2.5 rounded-full ${product.active ? 'bg-success' : 'bg-destructive'}`} />
                  <span className="sr-only">{product.active ? dictionary.active : dictionary.inactive}</span>
                </span>
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <Link className={buttonVariants({ size: 'sm', variant: 'outline' })}
                    href={`/products/${encodeURIComponent(product.id)}`} prefetch={false}>
                    <ChartNoAxesCombined aria-hidden="true" />{dictionary.productDetails.stats}
                  </Link>
                  {product.active && product.trackStock && (
                    <AddButtonLink size="sm" href={stockRestockHref(product.id)}>
                      {dictionary.stock.restock}
                    </AddButtonLink>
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
          })}
          {filtered.length === 0 && (
            <TableEmpty colSpan={secondaryLanguage === 'none' ? 6 : 7}>{dictionary.noProducts}</TableEmpty>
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
