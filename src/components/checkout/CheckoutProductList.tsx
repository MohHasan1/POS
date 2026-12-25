import { ExternalLink } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef } from 'react'

import { ProductInternalInfoButton } from '@/components/products/ProductInternalInfoButton'
import { Button, buttonVariants } from '@/components/ui/button'
import { configuredCheckoutCost } from '@/lib/checkout-cost'
import type { Dictionary } from '@/lib/localization'
import { localizedName, normalizedTranslations, type MarketProfile, type SecondaryLanguage } from '@/lib/market'
import type { ProductSummary } from '@/lib/pos-types'
import type { ProductBuyingEstimates } from '@/lib/product-pricing'
import type { ProductSearchEntry } from '@/lib/product-search'
import { stockUnitLabel } from '@/lib/stock-unit-definitions'

import { CheckoutProductNames } from './CheckoutProductNames'
import { CheckoutUnitPrices } from './CheckoutUnitPrices'

type SellUnit = ProductSearchEntry['units'][number]

export function CheckoutProductList({ buyingEstimates, dictionary, market, moneyLocale, onAdd, entries, secondaryLanguage }: {
  buyingEstimates?: ProductBuyingEstimates
  dictionary: Dictionary
  market: MarketProfile
  moneyLocale: string
  onAdd: (product: ProductSummary, unit: SellUnit) => void
  entries: readonly ProductSearchEntry[]
  secondaryLanguage: SecondaryLanguage
}) {
  const copy = dictionary.stock
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [entries])
  return (
    <div ref={list} className="cart-scroll-area max-h-[46vh] min-h-0 divide-y overflow-y-auto lg:max-h-none lg:flex-1">
      {entries.map(({ product, units }) => {
        const [first] = units
        if (!first) return null
        const secondaryName = localizedName(normalizedTranslations(product.translations, {
          ar: product.nameArabic, bn: product.nameBangla,
        }), secondaryLanguage)
        const names = <CheckoutProductNames english={product.nameEnglish} secondary={secondaryName} language={secondaryLanguage} className="text-sm" />
        const available = product.trackStock && (
          <span className="text-xs text-muted-foreground">{copy.onHand} {product.stockOnHand ?? 0} {copy.pieces.toLocaleLowerCase()}</span>
        )
        const prices = (unit: SellUnit) => (
          <CheckoutUnitPrices
            buying={buyingEstimates && product.trackStock ? { estimate: buyingEstimates[product.id]?.[unit.key] } : undefined}
            cost={product.trackStock ? undefined : configuredCheckoutCost(product.unitCostMinor)}
            dictionary={dictionary} includesVat={product.priceIncludesVat && product.vatCategory === 'standard'}
            market={market} moneyLocale={moneyLocale} sellingMinor={unit.priceMinor} showCost={Boolean(buyingEstimates)} />
        )
        const details = buyingEstimates && (
          <Link
            aria-label={dictionary.productDetails.openInNewTab.replace('{product}', product.nameEnglish)}
            className={buttonVariants({ variant: 'outline', size: 'icon' })}
            href={`/products/${encodeURIComponent(product.id)}`}
            prefetch={false}
            rel="noopener noreferrer"
            target="_blank"
            title={dictionary.productDetails.openInNewTab.replace('{product}', product.nameEnglish)}
          >
            <ExternalLink aria-hidden="true" />
          </Link>
        )
        const internalInfo = <ProductInternalInfoButton name={product.nameEnglish} info={product.internalInfo} dictionary={dictionary} />

        if (units.length === 1) {
          return (
            <div key={product.id} className="flex items-center gap-2 bg-muted/20 dark:bg-card">
              <Button variant="ghost" type="button" aria-description={dictionary.addToCart} onClick={() => onAdd(product, first)}
                className="grid h-auto min-h-11 min-w-0 flex-1 grid-cols-1 gap-2 rounded-none px-3 py-2.5 text-left whitespace-normal hover:bg-muted/70 sm:grid-cols-[minmax(0,1fr)_auto] dark:hover:bg-accent">
                <span className="min-w-0">
                  {names}
                  {product.trackStock && <span className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                    <span>{stockUnitLabel(first.name, first.pieces, copy.pieces)}</span>{available}
                  </span>}
                </span>
                {prices(first)}
              </Button>
              {(details || product.internalInfo) && <div className="flex shrink-0 items-center gap-1.5 pr-3">{internalInfo}{details}</div>}
            </div>
          )
        }

        return (
          <div key={product.id} className="space-y-2 bg-muted/20 px-3 py-2.5 dark:bg-card">
            <div className="flex items-center justify-between gap-3">
              {names}
              {(details || product.internalInfo) && <div className="flex shrink-0 items-center gap-1.5">{internalInfo}{details}</div>}
            </div>
            <div role="group" aria-label={copy.chooseSaleUnit.replace('{product}', product.nameEnglish)} className="flex flex-wrap items-center gap-1.5">
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">{copy.sellBy}</span>{available}
              </div>
              {units.map((unit) => (
                <Button key={unit.key} type="button" variant="outline" size="sm" aria-description={dictionary.addToCart} onClick={() => onAdd(product, unit)}
                  className="h-auto min-h-11 max-w-full flex-col items-start gap-0.5 px-2.5 py-1.5 text-left whitespace-normal">
                  <span className="font-semibold">
                    {stockUnitLabel(unit.name, unit.pieces, copy.pieces)}
                  </span>
                  {prices(unit)}
                </Button>
              ))}
            </div>
          </div>
        )
      })}
      {!entries.length && <p className="bg-muted/35 p-8 text-center text-sm text-muted-foreground">{dictionary.noProducts}</p>}
    </div>
  )
}
