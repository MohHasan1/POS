import { ArrowUpDown } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { ProductsManager } from '@/components/products/ProductsManager'
import { buttonVariants } from '@/components/ui/button'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getProductBuyingEstimates } from '@/services/product-pricing'
import { getProducts } from '@/services/products'
import { getShopSettings, marketContextFromSettings } from '@/services/settings'
import { getStockUnitDefinitions } from '@/services/stock-unit-definitions'

export const metadata: Metadata = { title: 'Products' }

export default async function ProductsPage() {
  await requirePosAccess('/products')
  const [{ dictionary }, products, settings, stockUnitDefinitions] = await Promise.all([
    getDictionary(),
    getProducts(true),
    getShopSettings(),
    getStockUnitDefinitions(),
  ])
  const market = marketContextFromSettings(settings)
  const buyingEstimates = await getProductBuyingEstimates(products)

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{dictionary.products}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{dictionary.productDescription}</p>
        </div>
        <Link
          href="/products/import-export"
          className={buttonVariants({ variant: 'outline' })}
        >
          <ArrowUpDown aria-hidden="true" />
          {dictionary.importExportProducts}
        </Link>
      </header>
      <ProductsManager
        buyingEstimates={buyingEstimates}
        defaultPriceIncludesVat={settings.defaultPriceIncludesVat ?? false}
        dictionary={dictionary}
        products={products}
        market={market.profile}
        secondaryLanguage={market.secondaryLanguage}
        autoTranslateProducts={market.autoTranslateProducts}
        stockUnitDefinitions={stockUnitDefinitions}
      />
    </div>
  )
}
