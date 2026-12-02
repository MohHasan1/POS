import { stockUnits } from './stock'
import type { Product } from '@/payload-types'

export type BuyingEstimate = { amountMinor: number; source: 'sameUnit' | 'allPurchases' | 'configured' }
export type ProductBuyingEstimates = Record<string, Record<string, BuyingEstimate>>

type PriceRange = { minMinor: number; maxMinor: number; averageMinor: number }

export type BuyingUnitPrices = {
  key: string
  name: string
  pieces: number
  observed?: PriceRange
  allPurchasesMinor?: number
  fallbackMinor?: number
}

export type PurchasePricePoint = {
  id: string
  purchaseId: string
  number: string
  date: string
  priceMinor: number
  quantity: number
}

export type SellingUnitPrices = PriceRange & {
  key: string
  name?: string
  quantityMilliunits: number
  netMinor: number
}

export type RecentProductSale = {
  id: string
  invoiceId: string
  invoiceNumber: string
  issuedAt: string
  unitName?: string
  quantityMilliunits: number
  netMinor: number
}

export class PriceHistory {
  private totalMinor = 0n
  private totalQuantity = 0n
  private minMinor = Infinity
  private maxMinor = 0

  constructor(private readonly unitScale = 1) {}

  add(totalMinor: number, quantity: number) {
    const unitPrice = this.round(BigInt(totalMinor) * BigInt(this.unitScale), BigInt(quantity))
    this.totalMinor += BigInt(totalMinor)
    this.totalQuantity += BigInt(quantity)
    this.minMinor = Math.min(this.minMinor, unitPrice)
    this.maxMinor = Math.max(this.maxMinor, unitPrice)
    return unitPrice
  }

  average(unitScale = this.unitScale) {
    return this.totalQuantity > 0n
      ? this.round(this.totalMinor * BigInt(unitScale), this.totalQuantity)
      : undefined
  }

  range(): PriceRange | undefined {
    const averageMinor = this.average()
    return averageMinor === undefined ? undefined : { minMinor: this.minMinor, maxMinor: this.maxMinor, averageMinor }
  }

  private round(numerator: bigint, denominator: bigint) {
    return Number((numerator + denominator / 2n) / denominator)
  }
}

type HistoricalBuyingUnit = Pick<BuyingUnitPrices, 'key' | 'name' | 'pieces'>

export class BuyingPriceHistory {
  private all = new PriceHistory()
  private byUnit = new Map<string, PriceHistory>()

  add(unitKey: string, piecesPerUnit: number, quantity: number, costMinor: number) {
    let history = this.byUnit.get(unitKey)
    if (!history) {
      history = new PriceHistory()
      this.byUnit.set(unitKey, history)
    }
    this.all.add(costMinor, quantity * piecesPerUnit)
    return history.add(costMinor, quantity)
  }

  prices(product: Product, purchasedUnits: Iterable<HistoricalBuyingUnit> = []): BuyingUnitPrices[] {
    const units = stockUnits(product)
    const configured = units.flatMap(({ key, name, pieces, buy, sell, fallbackCostMinor }) => {
      const observed = this.byUnit.get(key)?.range()
      const allPurchasesMinor = this.all.average(pieces)
      const fallbackMinor = allPurchasesMinor === undefined ? fallbackCostMinor ?? undefined : undefined
      return buy || sell || observed
        ? [{ key, name, pieces, observed, allPurchasesMinor, ...(fallbackMinor !== undefined && { fallbackMinor }) }]
        : []
    })
    const configuredKeys = new Set(units.map(({ key }) => key))
    for (const unit of purchasedUnits) {
      if (configuredKeys.has(unit.key)) continue
      configured.push({
        ...unit,
        observed: this.byUnit.get(unit.key)?.range(),
        allPurchasesMinor: this.all.average(unit.pieces),
      })
    }
    return configured
  }
}

export function preferredBuyingEstimate({ observed, allPurchasesMinor, fallbackMinor }: BuyingUnitPrices): BuyingEstimate | undefined {
  if (observed) return { amountMinor: observed.averageMinor, source: 'sameUnit' }
  if (allPurchasesMinor !== undefined) return { amountMinor: allPurchasesMinor, source: 'allPurchases' }
  if (fallbackMinor !== undefined) return { amountMinor: fallbackMinor, source: 'configured' }
}
