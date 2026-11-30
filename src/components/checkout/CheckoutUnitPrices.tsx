import type { CheckoutCost } from '@/lib/checkout-cost'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { BuyingEstimate } from '@/lib/product-pricing'

function costLabel(dictionary: Dictionary, showsVat: boolean, source: CheckoutCost['source']) {
  const copy = dictionary.stock
  if (source === 'stock') return showsVat ? copy.stockCostExVat : copy.shopCost
  if (source === 'estimated') return showsVat ? copy.estimatedCostExVat : copy.estimated
  return showsVat ? copy.unitCostExVat : dictionary.unitCost
}

export function sellingPriceLabel(dictionary: Dictionary, showsVat: boolean, includesVat: boolean) {
  if (!showsVat) return dictionary.stock.sellingPrice
  return includesVat ? dictionary.stock.sellingPriceIncVat : dictionary.stock.sellingPriceExVat
}

export function CheckoutCostValue({ cost, dictionary, market, moneyLocale, inline }: {
  cost?: CheckoutCost
  dictionary: Dictionary
  market: MarketProfile
  moneyLocale: string
  inline?: boolean
}) {
  if (!cost) return <span className="text-muted-foreground">{dictionary.stock.costUnavailable}</span>
  return (
    <span className={inline ? 'inline-flex flex-wrap items-baseline gap-x-2' : 'block'}>
      <span className="block text-muted-foreground">{costLabel(dictionary, market.taxMode === 'saudiVat', cost.source)}</span>
      <span className="block font-medium">{formatMoney(cost.amountMinor, market, moneyLocale)}</span>
    </span>
  )
}

export function CheckoutBuyingEstimate({ estimate, dictionary, market, moneyLocale, inline }: {
  estimate?: BuyingEstimate
  dictionary: Dictionary
  market: MarketProfile
  moneyLocale: string
  inline?: boolean
}) {
  const copy = dictionary.productDetails
  const title = market.taxMode === 'saudiVat' ? copy.buyingEstimateExVat : copy.buyingEstimate
  const source = estimate && copy[estimate.source === 'configured' ? 'fallbackBuyingCost' : estimate.source]
  return (
    <span className={inline ? 'inline-flex flex-wrap items-baseline gap-x-2' : 'block'}>
      <span className="block text-muted-foreground">{title}</span>
      {estimate ? (
        <span className="block font-medium">
          {formatMoney(estimate.amountMinor, market, moneyLocale)}
          <span className="font-normal text-muted-foreground"> · {source}</span>
        </span>
      ) : <span className="block text-muted-foreground">{copy.noPurchases}</span>}
    </span>
  )
}

export function CheckoutUnitPrices({ buying, cost, dictionary, includesVat, market, moneyLocale, sellingMinor, showCost }: {
  buying?: { estimate?: BuyingEstimate }
  cost?: CheckoutCost
  dictionary: Dictionary
  includesVat: boolean
  market: MarketProfile
  moneyLocale: string
  sellingMinor: number
  showCost: boolean
}) {
  const showsVat = market.taxMode === 'saudiVat'
  const money = (minor: number) => formatMoney(minor, market, moneyLocale)
  return (
    <span className="flex min-w-0 gap-4 text-xs tabular-nums">
      {showCost && (
        <span className="min-w-0">
          {buying
            ? <CheckoutBuyingEstimate estimate={buying.estimate} dictionary={dictionary} market={market} moneyLocale={moneyLocale} />
            : <CheckoutCostValue cost={cost} dictionary={dictionary} market={market} moneyLocale={moneyLocale} />}
        </span>
      )}
      <span className="min-w-0">
        {showCost && <span className="block text-muted-foreground">{sellingPriceLabel(dictionary, showsVat, includesVat)}</span>}
        <span className="block font-semibold">{money(sellingMinor)}</span>
      </span>
    </span>
  )
}
