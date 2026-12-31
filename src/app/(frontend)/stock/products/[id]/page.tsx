import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'

import { ProductEditorDialog } from '@/components/products/ProductEditorDialog'
import { StockCountDialog } from '@/components/stock/StockCountDialog'
import { StockHistorySection } from '@/components/stock/StockHistorySection'
import { StockSettingsForm } from '@/components/stock/StockSettingsForm'
import { StockUnitEquivalents } from '@/components/stock/StockUnitEquivalents'
import { Badge } from '@/components/ui/badge'
import { ActionGroups } from '@/components/ui/action-groups'
import { NavigationButtonLink, buttonVariants } from '@/components/ui/button'
import { getDictionary } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { preferredBuyingEstimate } from '@/lib/product-pricing'
import { requirePosAccess } from '@/lib/require-pos-access'
import { stockRestockHref } from '@/lib/stock'
import { stockHref, stockQuery } from '@/lib/stock-query'
import { getShopSettings, marketContextFromSettings } from '@/services/settings'
import { getStockHistory, getStockProduct, getVisibleStockCountTotal } from '@/services/stock'
import { getCountCostCorrections } from '@/services/stock-count-cost'
import { getCountPurgeCandidates } from '@/services/stock-count-purge'
import { getStockUnitDefinitions } from '@/services/stock-unit-definitions'
import { getConfiguredBuyingUnitPrices } from '@/services/product-pricing'
import { getProductCategories } from '@/services/product-categories'

export default async function StockProductPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ page?: string; history?: string }>
}) {
  const { id } = await params
  const query = await searchParams
  const path = `/stock/products/${id}`
  await requirePosAccess(path, query)
  const { page } = stockQuery(query)
  const deleted = query.history === 'deleted'
  const corrections = query.history === 'cost-corrections'
  const [product, { dictionary, locale }, settings, history, definitions, visibleCountTotal, categories, correctionHistory, purgeCandidates] = await Promise.all([
    getStockProduct(id), getDictionary(), getShopSettings(), corrections ? null : getStockHistory({ product: id, page, deletedCounts: deleted }),
    getStockUnitDefinitions(), getVisibleStockCountTotal(id), getProductCategories(),
    corrections ? getCountCostCorrections(id, page) : null,
    deleted ? getCountPurgeCandidates(id) : undefined,
  ])
  if (!product) notFound()
  const totalPages = Math.max(1, correctionHistory?.totalPages ?? history?.totalPages ?? 1)
  if (page > totalPages) {
    redirect(stockHref(path, { page: totalPages, history: corrections ? 'cost-corrections' : deleted ? 'deleted' : undefined }))
  }
  const pricing = (await getConfiguredBuyingUnitPrices([product])).get(id) ?? []
  const prices = Object.fromEntries(pricing.map((unit) => [unit.key, unit]))
  const preferred = Object.fromEntries(pricing.flatMap((unit) => {
    const estimate = preferredBuyingEstimate(unit)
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
        <ActionGroups navigation={<>
          {product.trackStock && <Link href={`/products/stats/missing-costs?product=${id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>{copy.fixMissingCosts}</Link>}
          <Link href="/products" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{dictionary.products}</Link>
          <Link href="/stock" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{copy.title}</Link>
          <Link href="/stock/units" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{copy.manageUnitCatalog}</Link>
          <Link href={`/products/${encodeURIComponent(id)}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {dictionary.productDetails.stats}
          </Link>
          {product.trackStock && product.active && (
            <NavigationButtonLink href={stockRestockHref(product.id)} size="sm">{copy.restock}</NavigationButtonLink>
          )}
        </>} actions={<>
          <ProductEditorDialog
            showTrigger
            product={product}
            dictionary={dictionary}
            market={profile}
            secondaryLanguage={secondaryLanguage}
            autoTranslateProducts={autoTranslateProducts}
            defaultPriceIncludesVat={settings.defaultPriceIncludesVat ?? false}
            categories={categories}
          />
          {product.trackStock && product.active && (
            <StockCountDialog dictionary={dictionary} market={profile} numberLocale={numberLocale}
              product={product} estimates={preferred} />
          )}
        </>} />
      </header>
      {product.trackStock && (
        <section aria-labelledby="stock-by-unit" className="rounded-xl bg-card px-4 py-3 shadow-sm">
          <h2 id="stock-by-unit" className="text-sm font-semibold">{copy.unitEquivalents}</h2>
          <StockUnitEquivalents product={product} dictionary={dictionary} locale={numberLocale}
            includeSinglePieceUnits className="space-y-0 text-base font-medium text-foreground sm:flex sm:flex-wrap sm:gap-x-5" />
        </section>
      )}
      <StockSettingsForm dictionary={dictionary} market={profile} product={product} definitions={definitions}
        prices={prices} />
      {product.trackStock && <StockHistorySection dictionary={dictionary} market={profile} product={product} estimates={preferred}
        rows={history?.docs ?? []} correctionRows={correctionHistory?.docs ?? []} corrections={corrections}
        page={page} totalPages={totalPages} deleted={deleted}
        visibleCountTotal={visibleCountTotal} purgeCandidates={purgeCandidates} />}
    </div>
  )
}
