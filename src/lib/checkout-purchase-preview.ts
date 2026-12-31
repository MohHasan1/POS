import { allocateStockCharges } from './stock-charges'
import type { CheckoutStockCosts } from './checkout-cost'
import type { ProductSummary } from './pos-types'
import { checkoutPurchaseLot, proportionalStockCost, stockUnits, type CheckoutPurchaseInput } from './stock'

export function previewCheckoutPurchase(products: ProductSummary[], costs: CheckoutStockCosts | undefined,
  salePieces: ReadonlyMap<string, number>, purchase: CheckoutPurchaseInput | null) {
  const added = new Map<string, number>()
  if (!purchase) return { products, costs, added }

  const byId = new Map(products.map((product) => [product.id, product]))
  const reserved = new Map<string, number>()
  const stock: CheckoutStockCosts = { ...costs }
  const newLots = new Map<string, CheckoutStockCosts[string]['lots']>()
  const shares = allocateStockCharges(purchase.items.map((row) => ({
    productId: row.productId, quantity: row.quantity,
    piecesPerUnit: byId.has(row.productId) ? stockUnits(byId.get(row.productId)!).find(({ key }) => key === row.unitKey)?.pieces ?? 1 : 1,
  })), purchase.charges ?? [])
  for (const [index, row] of purchase.items.entries()) {
    const product = byId.get(row.productId)
    const sold = salePieces.get(row.productId)
    if (!product?.active || !product.trackStock || !sold) continue
    const unit = stockUnits(product).find(({ key, buy }) => buy && key === row.unitKey)
    if (!unit) continue

    const pieces = row.quantity * unit.pieces
    const costMinor = row.lineTotalMinor - (row.excludedVatMinor ?? 0) + shares[index]
    const previousAdded = added.get(product.id) ?? 0
    const previousReserved = reserved.get(product.id) ?? 0
    const lot = checkoutPurchaseLot((product.stockOnHand ?? 0) + previousAdded, pieces, sold, previousReserved)
    added.set(product.id, previousAdded + pieces)
    reserved.set(product.id, previousReserved + lot.reserved)

    const lots = newLots.get(product.id) ?? []
    if (lot.remainingPieces) lots.push({
      remainingPieces: lot.remainingPieces,
      remainingCostMinor: proportionalStockCost(costMinor, lot.remainingPieces, pieces),
      checkoutPurchase: { costMinor, pieces, usedPieces: 0 },
    })
    newLots.set(product.id, lots)
    const original = costs?.[product.id]
    stock[product.id] = { lots: [...lots, ...(original?.lots ?? [])], fallback: { pieces, costMinor },
      unitFallbacks: original?.unitFallbacks ?? {} }
  }
  return {
    products: products.map((product) => added.has(product.id)
      ? { ...product, stockOnHand: (product.stockOnHand ?? 0) + (added.get(product.id) ?? 0) } : product),
    costs: stock,
    added,
  }
}
