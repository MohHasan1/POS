import Link from 'next/link'
import { notFound } from 'next/navigation'

import { ProductEditorDialog } from '@/components/products/ProductEditorDialog'
import { StockCountDialog } from '@/components/stock/StockCountDialog'
import { StockHistoryTable } from '@/components/stock/StockHistoryTable'
import { StockPagination } from '@/components/stock/StockNavigation'
import { StockSettingsForm } from '@/components/stock/StockSettingsForm'
import { StockUnitEquivalents } from '@/components/stock/StockUnitEquivalents'
import { Badge } from '@/components/ui/badge'
import { AddButtonLink, buttonVariants } from '@/components/ui/button'
import { getDictionary } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { calculatedBuyingEstimate } from '@/lib/product-pricing'
import { requirePosAccess } from '@/lib/require-pos-access'
import { stockRestockHref } from '@/lib/stock'
import { stockHref, stockQuery } from '@/lib/stock-query'
import { getShopSettings, marketContextFromSettings } from '@/services/settings'
import { getStockHistory, getStockProduct, hasLegacyZeroCostCounts } from '@/services/stock'
import { getStockUnitDefinitions } from '@/services/stock-unit-definitions'
import { getConfiguredBuyingUnitPrices } from '@/services/product-pricing'

export default async function StockProductPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }>
}) {
  const { id } = await params
  const query = await searchParams
  const path = `/stock/products/${id}`
  await requirePosAccess(path, query)
  const { page } = stockQuery(query)
  const [product, { dictionary, locale }, settings, history, definitions, legacyZeroCostCounts] = await Promise.all([
    getStockProduct(id), getDictionary(), getShopSettings(), getStockHistory({ product: id, page }),
    getStockUnitDefinitions(), hasLegacyZeroCostCounts(id),
  ])
  if (!product) notFound()
  const pricing = (await getConfiguredBuyingUnitPrices([product])).get(id) ?? []
  const estimates = Object.fromEntries(pricing.flatMap((unit) => {
    const estimate = calculatedBuyingEstimate(unit)
    return estimate ? [[unit.key, estimate]] : []
  }))
  const { profile, secondaryLanguage, autoTranslateProducts } = marketContextFromSettings(settings)
  const numberLocale = marketLocale(profile, locale)
  const copy = dictionary.stock
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{product.nameEnglish}</h1>
            <Badge variant="secondary">{product.trackStock ? copy.tracked : copy.service}</Badge>
          </div>
          {product.sku && <p className="text-sm text-muted-foreground">SKU · {product.sku}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/products" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{dictionary.products}</Link>
          <Link href="/stock" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{copy.title}</Link>
          <Link href={`/products/${encodeURIComponent(id)}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {dictionary.productDetails.stats}
          </Link>
          <ProductEditorDialog
            showTrigger
            product={product}
            dictionary={dictionary}
            market={profile}
            secondaryLanguage={secondaryLanguage}
            autoTranslateProducts={autoTranslateProducts}
            defaultPriceIncludesVat={settings.defaultPriceIncludesVat ?? false}
          />
          {product.trackStock && product.active && (
            <>
              <StockCountDialog dictionary={dictionary} market={profile} product={product} />
              <AddButtonLink href={stockRestockHref(product.id)} size="xl">{copy.restock}</AddButtonLink>
            </>
          )}
        </div>
      </header>
      {product.trackStock && (
        <section aria-labelledby="stock-by-unit" className="rounded-xl bg-card px-4 py-3 shadow-sm">
          <h2 id="stock-by-unit" className="text-sm font-semibold">{copy.unitEquivalents}</h2>
          <StockUnitEquivalents product={product} dictionary={dictionary} locale={numberLocale}
            includeSinglePieceUnits className="space-y-0 text-base font-medium text-foreground sm:flex sm:flex-wrap sm:gap-x-5" />
        </section>
      )}
      <StockSettingsForm dictionary={dictionary} market={profile} product={product} definitions={definitions}
        estimates={estimates} hasLegacyZeroCostCounts={legacyZeroCostCounts} />
      {product.trackStock && <section className="space-y-3">
        <h2 className="text-lg font-semibold">{copy.history}</h2>
        <StockHistoryTable dictionary={dictionary} market={profile} rows={history.docs} />
        <StockPagination dictionary={dictionary} page={page} total={history.totalPages} href={(value) => stockHref(path, { page: value })} />
      </section>}
    </div>
  )
}
