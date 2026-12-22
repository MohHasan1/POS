import Link from 'next/link'
import { notFound } from 'next/navigation'

import { ProductBuyingDetails } from '@/components/products/ProductBuyingDetails'
import { ProductInternalInfoButton } from '@/components/products/ProductInternalInfoButton'
import { InventoryValueCards } from '@/components/products/InventoryValueCards'
import { ProductSellingDetails } from '@/components/products/ProductSellingDetails'
import { buttonVariants } from '@/components/ui/button'
import { getDictionary } from '@/lib/localization'
import { localizedName, marketLocale, normalizedTranslations } from '@/lib/market'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getProductBuyingHistory, getProductSellingHistory } from '@/services/product-pricing'
import { getMarketContext } from '@/services/settings'
import { getStockProduct } from '@/services/stock'
import { getInventorySnapshot } from '@/services/inventory-stats'

export default async function ProductDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const safeId = encodeURIComponent(id)
  await requirePosAccess(`/products/${safeId}`)
  const [product, { dictionary, locale }, { profile, secondaryLanguage }] = await Promise.all([
    getStockProduct(id), getDictionary(), getMarketContext(),
  ])
  if (!product) notFound()
  const [buying, selling, inventory] = await Promise.all([
    getProductBuyingHistory(product), getProductSellingHistory(product),
    product.trackStock ? getInventorySnapshot(profile, id) : undefined,
  ])
  const moneyLocale = marketLocale(profile, locale)
  const secondaryName = localizedName(normalizedTranslations(product.translations, {
    ar: product.nameArabic, bn: product.nameBangla,
  }), secondaryLanguage)

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="min-w-0 text-2xl font-semibold wrap-anywhere tracking-tight">{product.nameEnglish}</h1>
            <ProductInternalInfoButton name={product.nameEnglish} info={product.internalInfo} dictionary={dictionary} />
          </div>
          {secondaryName && secondaryName !== product.nameEnglish && (
            <p lang={secondaryLanguage} dir="auto" className="w-fit max-w-full text-sm wrap-anywhere text-muted-foreground">
              {secondaryName}
            </p>
          )}
          {product.sku && <p className="text-sm text-muted-foreground">{dictionary.sku} · {product.sku}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/products" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{dictionary.products}</Link>
          {product.trackStock && (
            <Link href={`/stock/products/${safeId}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {dictionary.stock.settings}
            </Link>
          )}
        </div>
      </header>
      {inventory && <InventoryValueCards rows={inventory.rows} dictionary={dictionary} market={profile}
        numberLocale={moneyLocale} singleProduct />}
      <ProductBuyingDetails {...buying} dictionary={dictionary} market={profile} locale={moneyLocale} />
      <ProductSellingDetails {...selling} product={product} dictionary={dictionary} market={profile} locale={moneyLocale} />
    </div>
  )
}
