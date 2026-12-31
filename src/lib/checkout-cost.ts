import { stockRateTotal } from './stock-cost-rate'
import { allocatedPurchaseCost, proportionalStockCost, type StockFallback } from './stock'
import type { BuyingEstimate, BuyingPriceHistory } from './product-pricing'

type CostLot = {
  remainingPieces: number
  remainingCostMinor: number
  unpriced?: boolean
  checkoutPurchase?: { costMinor: number; pieces: number; usedPieces: number }
}

export type CheckoutStockCosts = Record<string, {
  lots: CostLot[]
  prices?: Record<string, BuyingEstimate>
  purchaseHistory?: ReturnType<BuyingPriceHistory['snapshot']>
  fallback: StockFallback | null
  unitFallbacks: Record<string, StockFallback>
}>

type CostPosition = { index: number; remainder?: CostLot }
type StockCost = CheckoutStockCosts[string]

type SaleCost = {
  amountMinor: number
  source: BuyingEstimate['source'] | 'purchase'
}

export type CheckoutCost = SaleCost | { amountMinor: number; source: 'estimated' }

// The inventory ledger consumes actual lots. Profit uses the selected buying rate,
// except for pieces explicitly bought for this sale.
export function saleBuyingCost(rate: BuyingEstimate | undefined, pieces: number, piecesPerUnit: number,
  stockCost?: { source: 'stock'; amountMinor: number }, purchase = { pieces: 0, costMinor: 0 }): SaleCost | undefined {
  if (rate?.source === 'fallback') {
    return { source: rate.source, amountMinor: stockRateTotal(rate.amountMinor, rate.amountSubminor, pieces, piecesPerUnit) }
  }
  if (purchase.pieces === pieces) return { source: 'purchase', amountMinor: purchase.costMinor }
  if (!rate || (rate.source === 'stock' && stockCost)) return stockCost
  const amount = stockRateTotal(rate.amountMinor, rate.amountSubminor, pieces - purchase.pieces, piecesPerUnit)
  return { source: purchase.pieces ? 'purchase' : rate.source, amountMinor: amount + purchase.costMinor }
}

export function estimateStockCost(
  stock: StockCost, pieces: number, position: CostPosition = { index: 0 }, stockUnitKey?: string,
  piecesPerUnit = 1,
): CheckoutCost | undefined {
  let cost = 0
  let remaining = pieces
  let unpriced = false
  const direct = { pieces: 0, costMinor: 0 }
  while (remaining > 0) {
    const lot = position.remainder ?? stock.lots[position.index]
    if (!lot) break
    const used = Math.min(remaining, lot.remainingPieces)
    const purchase = lot.checkoutPurchase
    const usedCost = purchase
      ? allocatedPurchaseCost(purchase.costMinor, purchase.pieces, purchase.usedPieces, used)
      : proportionalStockCost(lot.remainingCostMinor, used, lot.remainingPieces)
    cost += usedCost
    if (purchase) {
      direct.pieces += used
      direct.costMinor += usedCost
    }
    if (lot.unpriced) unpriced = true
    remaining -= used
    if (used === lot.remainingPieces) {
      position.index++
      position.remainder = undefined
    } else {
      position.remainder = { ...lot, remainingPieces: lot.remainingPieces - used, remainingCostMinor: lot.remainingCostMinor - usedCost,
        checkoutPurchase: purchase && { ...purchase, usedPieces: purchase.usedPieces + used } }
    }
  }
  const rate = stockUnitKey ? stock.prices?.[stockUnitKey] : undefined
  if (rate && rate.source !== 'stock') return saleBuyingCost(rate, pieces, piecesPerUnit, undefined, direct)
  if (unpriced) return undefined
  if (!remaining) return { amountMinor: cost, source: direct.pieces ? 'purchase' : 'stock' }
  const fallback = stock.fallback ?? (stockUnitKey ? stock.unitFallbacks[stockUnitKey] : undefined)
  if (!fallback) return undefined
  return {
    amountMinor: cost + stockRateTotal(fallback.costMinor, fallback.costSubminor, remaining, fallback.pieces),
    source: 'estimated',
  }
}

export function configuredCheckoutCost(unitCostMinor?: number | null, quantityMilliunits = 1_000): CheckoutCost | undefined {
  return unitCostMinor != null ? { amountMinor: Math.round(unitCostMinor * quantityMilliunits / 1_000), source: 'configured' } : undefined
}

export function estimateCartCosts(stock: CheckoutStockCosts, lines: readonly {
  productId?: string
  quantityMilliunits: number
  piecesPerUnit?: number
  stockUnitKey?: string
  unitCostMinor?: number | null
}[], deductFromStock = true): (CheckoutCost | undefined)[] {
  const positions = new Map<string, CostPosition>()
  return lines.map(({ productId, quantityMilliunits, piecesPerUnit, stockUnitKey, unitCostMinor }) => {
    const inventory = productId ? stock[productId] : undefined
    if (inventory && productId && piecesPerUnit) {
      if (!deductFromStock) {
        const rate = stockUnitKey ? inventory.prices?.[stockUnitKey] : undefined
        return saleBuyingCost(rate, quantityMilliunits / 1_000 * piecesPerUnit, piecesPerUnit)
      }
      const position = positions.get(productId) ?? { index: 0 }
      positions.set(productId, position)
      return estimateStockCost(inventory, quantityMilliunits / 1_000 * piecesPerUnit, position, stockUnitKey, piecesPerUnit)
    }
    return configuredCheckoutCost(unitCostMinor, quantityMilliunits)
  })
}
