import { ArrowUpDown } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { PageHeader } from '@/components/layout/PageHeader'
import { ProductsManager } from '@/components/products/ProductsManager'
import { ProductOverview } from '@/components/products/ProductOverview'
import { buttonVariants } from '@/components/ui/button'
import { getDictionary } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getProductBuyingEstimates } from '@/services/product-pricing'
import { getProducts } from '@/services/products'
import { getShopSettings, marketContextFromSettings } from '@/services/settings'
import { getStockUnitDefinitions } from '@/services/stock-unit-definitions'

export const metadata: Metadata = { title: 'Products' }

export default async function ProductsPage() {
  await requirePosAccess('/products')
  const [{ dictionary, locale }, products, settings, stockUnitDefinitions] = await Promise.all([
    getDictionary(),
    getProducts(true),
    getShopSettings(),
    getStockUnitDefinitions(),
  ])
  const market = marketContextFromSettings(settings)
  const numberLocale = marketLocale(market.profile, locale)
  const buyingEstimates = await getProductBuyingEstimates(products)

  return (
    <div className="space-y-5">
      <PageHeader
        title={dictionary.products}
        description={dictionary.productDescription}
        actions={
          <Link
            href="/products/import-export"
            className={buttonVariants({ variant: 'outline' })}
          >
            <ArrowUpDown aria-hidden="true" />
            {dictionary.importExportProducts}
          </Link>
        }
      />
      <ProductOverview products={products} dictionary={dictionary} numberLocale={numberLocale} />
      <ProductsManager
        buyingEstimates={buyingEstimates}
        defaultPriceIncludesVat={settings.defaultPriceIncludesVat ?? false}
        dictionary={dictionary}
        products={products}
        market={market.profile}
        numberLocale={numberLocale}
        secondaryLanguage={market.secondaryLanguage}
        autoTranslateProducts={market.autoTranslateProducts}
        stockUnitDefinitions={stockUnitDefinitions}
      />
    </div>
  )
}
