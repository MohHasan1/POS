import { stockUnits } from './stock'
import { stockCostRateScale, stockRateSnapshot } from './stock-cost-rate'
import type { Dictionary } from './localization'
import type { Product } from '@/payload-types'

export type BuyingEstimate = { amountMinor: number; amountSubminor?: number; source: 'sameUnit' | 'allPurchases' | 'configured' | 'fallback' | 'stock' }
export type ProductBuyingEstimates = Record<string, Record<string, BuyingEstimate>>

type PriceRange = { minMinor: number; maxMinor: number; averageMinor: number }

export type BuyingUnitPrices = {
  key: string
  name: string
  pieces: number
  observed?: PriceRange
  allPurchasesMinor?: number
  fallbackMinor?: number
  fallbackSubminor?: number
  useFallbackCost?: boolean
  weighted?: BuyingEstimate
  stock?: BuyingEstimate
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
  piecesPerUnit?: number
  quantityMilliunits: number
  netMinor: number
}

export type RecentProductSale = {
  id: string
  invoiceId: string
  creditNoteId?: string
  invoiceNumber: string
  issuedAt: string
  unitName?: string
  piecesPerUnit?: number
  quantityMilliunits: number
  netMinor: number
}

export class PriceHistory {
  private totalMinor = 0n
  private totalQuantity = 0n
  private minMinor = Infinity
  private maxMinor = 0

  constructor(private readonly unitScale = 1) {}

  totals() {
    return { quantity: this.totalQuantity, costMinor: this.totalMinor }
  }

  addTotals({ quantity, costMinor }: ReturnType<PriceHistory['totals']>) {
    this.totalQuantity += quantity
    this.totalMinor += costMinor
  }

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

  rate(unitScale = this.unitScale) {
    const rate = this.average(unitScale * stockCostRateScale)
    return rate === undefined ? undefined : stockRateSnapshot(rate)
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

  snapshot() {
    return {
      all: this.all.totals(),
      byUnit: Object.fromEntries(Array.from(this.byUnit, ([key, history]) => [key, history.totals()])),
    }
  }

  constructor(snapshot?: ReturnType<BuyingPriceHistory['snapshot']>) {
    if (!snapshot) return
    this.all.addTotals(snapshot.all)
    for (const [key, totals] of Object.entries(snapshot.byUnit)) {
      const history = new PriceHistory()
      history.addTotals(totals)
      this.byUnit.set(key, history)
    }
  }

  add(unitKey: string, piecesPerUnit: number, quantity: number, costMinor: number) {
    let history = this.byUnit.get(unitKey)
    if (!history) {
      history = new PriceHistory()
      this.byUnit.set(unitKey, history)
    }
    this.all.add(costMinor, quantity * piecesPerUnit)
    return history.add(costMinor, quantity)
  }

  estimate(key: string, pieces: number): BuyingEstimate | undefined {
    const sameUnit = this.byUnit.get(key)?.rate()
    if (sameUnit) return { ...sameUnit, source: 'sameUnit' }
    const converted = this.all.rate(pieces)
    if (converted) return { ...converted, source: 'allPurchases' }
  }

  prices(product: Product, purchasedUnits: Iterable<HistoricalBuyingUnit> = []): BuyingUnitPrices[] {
    const units = stockUnits(product)
    const configured: BuyingUnitPrices[] = units.flatMap(({ key, name, pieces, buy, sell, fallbackCostMinor, fallbackCostSubminor, useFallbackCost }) => {
      const observed = this.byUnit.get(key)?.range()
      const allPurchasesMinor = this.all.average(pieces)
      const fallbackMinor = fallbackCostMinor ?? undefined
      return buy || sell || observed
        ? [{ key, name, pieces, observed, allPurchasesMinor, weighted: this.estimate(key, pieces),
            useFallbackCost: Boolean(useFallbackCost),
            ...(fallbackMinor !== undefined && { fallbackMinor }),
            ...(fallbackCostSubminor != null && { fallbackSubminor: fallbackCostSubminor }) }]
        : []
    })
    const configuredKeys = new Set(units.map(({ key }) => key))
    for (const unit of purchasedUnits) {
      if (configuredKeys.has(unit.key)) continue
      configured.push({
        ...unit,
        weighted: this.estimate(unit.key, unit.pieces),
        observed: this.byUnit.get(unit.key)?.range(),
        allPurchasesMinor: this.all.average(unit.pieces),
      })
    }
    return configured
  }
}

export function preferredBuyingEstimate(unit: BuyingUnitPrices): BuyingEstimate | undefined {
  if (!unit.useFallbackCost && unit.weighted) return unit.weighted
  if (unit.fallbackMinor === undefined) return unit.stock
  return {
    amountMinor: unit.fallbackMinor, source: unit.useFallbackCost ? 'fallback' : 'configured',
    ...(unit.fallbackSubminor !== undefined && { amountSubminor: unit.fallbackSubminor }),
  }
}

export function buyingPriceSourceLabel(copy: Dictionary['productDetails'], source: BuyingEstimate['source'] | 'custom') {
  if (source === 'configured' || source === 'fallback') return copy.fallbackBuyingCost
  if (source === 'custom') return copy.legacyBuyingPrice
  if (source === 'stock') return copy.recordedStockCost
  return copy[source]
}
