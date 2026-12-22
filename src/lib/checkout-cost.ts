import { stockRateTotal } from './stock-cost-rate'
import { allocatedPurchaseCost, proportionalStockCost, type StockFallback } from './stock'

type CostLot = {
  remainingPieces: number
  remainingCostMinor: number
  checkoutPurchase?: { costMinor: number; pieces: number; usedPieces: number }
}

export type CheckoutStockCosts = Record<string, {
  lots: CostLot[]
  fallback: StockFallback | null
  unitFallbacks: Record<string, StockFallback>
}>

type CostPosition = { index: number; remainder?: CostLot }
type StockCost = CheckoutStockCosts[string]

export type CheckoutCost = {
  amountMinor: number
  source: 'stock' | 'estimated' | 'configured'
}

export function estimateStockCost(
  stock: StockCost, pieces: number, position: CostPosition = { index: 0 }, stockUnitKey?: string,
): CheckoutCost | undefined {
  let cost = 0
  let remaining = pieces
  while (remaining > 0) {
    const lot = position.remainder ?? stock.lots[position.index]
    if (!lot) break
    const used = Math.min(remaining, lot.remainingPieces)
    const purchase = lot.checkoutPurchase
    const usedCost = purchase
      ? allocatedPurchaseCost(purchase.costMinor, purchase.pieces, purchase.usedPieces, used)
      : proportionalStockCost(lot.remainingCostMinor, used, lot.remainingPieces)
    cost += usedCost
    remaining -= used
    if (used === lot.remainingPieces) {
      position.index++
      position.remainder = undefined
    } else {
      position.remainder = { remainingPieces: lot.remainingPieces - used, remainingCostMinor: lot.remainingCostMinor - usedCost,
        checkoutPurchase: purchase && { ...purchase, usedPieces: purchase.usedPieces + used } }
    }
  }
  if (!remaining) return { amountMinor: cost, source: 'stock' }
  const fallback = stock.fallback ?? (stockUnitKey ? stock.unitFallbacks[stockUnitKey] : undefined)
  if (!fallback) return undefined
  return {
    amountMinor: cost + stockRateTotal(fallback.costMinor, fallback.costSubminor, remaining, fallback.pieces),
    source: 'estimated',
  }
}

export function configuredCheckoutCost(unitCostMinor?: number | null, quantityMilliunits = 1_000): CheckoutCost | undefined {
  return unitCostMinor ? { amountMinor: Math.round(unitCostMinor * quantityMilliunits / 1_000), source: 'configured' } : undefined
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
        const fallback = stockUnitKey ? inventory.unitFallbacks[stockUnitKey] : undefined
        return fallback ? { amountMinor: stockRateTotal(fallback.costMinor, fallback.costSubminor, quantityMilliunits, 1000), source: 'configured' } : undefined
      }
      const position = positions.get(productId) ?? { index: 0 }
      positions.set(productId, position)
      return estimateStockCost(inventory, quantityMilliunits / 1_000 * piecesPerUnit, position, stockUnitKey)
    }
    return configuredCheckoutCost(unitCostMinor, quantityMilliunits)
  })
}
