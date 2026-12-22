import type { CheckoutCost } from '@/lib/checkout-cost'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatStockRate } from '@/lib/stock-cost-rate'
import { formatMoney } from '@/lib/money'
import { buyingPriceSourceLabel, type BuyingEstimate } from '@/lib/product-pricing'

function costLabel(dictionary: Dictionary, showsVat: boolean, source: CheckoutCost['source']) {
  const copy = dictionary.stock
  if (source === 'stock') return showsVat ? copy.stockCostExVat : copy.shopCost
  if (source === 'estimated') return showsVat ? copy.estimatedCostExVat : copy.estimated
  return showsVat ? copy.unitCostExVat : dictionary.unitCost
}

export function sellingPriceLabel(dictionary: Dictionary, showsVat: boolean, includesVat: boolean) {
  const copy = dictionary.productDetails
  return showsVat ? `${copy.selling} · ${includesVat ? copy.inclVat : copy.exclVat}` : copy.selling
}

function buyingPriceLabel(dictionary: Dictionary, market: MarketProfile) {
  const copy = dictionary.productDetails
  return market.taxMode === 'saudiVat' ? `${copy.buying} · ${copy.exclVat}` : copy.buying
}

export function CheckoutCostValue({ cost, dictionary, market, moneyLocale, inline, asBuying }: {
  cost?: CheckoutCost
  dictionary: Dictionary
  market: MarketProfile
  moneyLocale: string
  inline?: boolean
  asBuying?: boolean
}) {
  if (!cost && !asBuying) return <span className="text-muted-foreground">{dictionary.stock.costUnavailable}</span>
  const label = asBuying ? buyingPriceLabel(dictionary, market) : costLabel(dictionary, market.taxMode === 'saudiVat', cost!.source)
  return (
    <span className={inline ? 'inline-flex flex-wrap items-baseline gap-x-2' : 'block'}>
      <span className="block text-muted-foreground">{label}</span>
      <span className="block font-medium">{cost ? formatMoney(cost.amountMinor, market, moneyLocale) : '—'}</span>
    </span>
  )
}

export function CheckoutBuyingPrice({ estimate, dictionary, market, moneyLocale, inline }: {
  estimate?: BuyingEstimate
  dictionary: Dictionary
  market: MarketProfile
  moneyLocale: string
  inline?: boolean
}) {
  const copy = dictionary.productDetails
  const source = estimate && buyingPriceSourceLabel(copy, estimate.source)
  return (
    <span className={inline ? 'inline-flex flex-wrap items-baseline gap-x-2' : 'block'}>
      <span className="block text-muted-foreground">{buyingPriceLabel(dictionary, market)}</span>
      {estimate ? (
        <span className="block font-medium">
          {formatStockRate(estimate.amountMinor, estimate.amountSubminor, market, moneyLocale)}
          <span className="font-normal text-muted-foreground"> · {source}</span>
        </span>
      ) : <span className="block text-muted-foreground">—</span>}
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
            ? <CheckoutBuyingPrice estimate={buying.estimate} dictionary={dictionary} market={market} moneyLocale={moneyLocale} />
            : <CheckoutCostValue asBuying cost={cost} dictionary={dictionary} market={market} moneyLocale={moneyLocale} />}
        </span>
      )}
      <span className="min-w-0">
        {showCost && <span className="block text-muted-foreground">{sellingPriceLabel(dictionary, showsVat, includesVat)}</span>}
        <span className="block font-semibold">{money(sellingMinor)}</span>
      </span>
    </span>
  )
}
