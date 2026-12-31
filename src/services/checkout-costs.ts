import config from '@payload-config'
import { getPayload } from 'payload'

import type { CheckoutStockCosts } from '@/lib/checkout-cost'
import { stockFallback, stockUnits } from '@/lib/stock'
import type { Product } from '@/payload-types'
import { isUnpricedCount } from '@/lib/stock-count-cost'
import { buyingEstimates, getBuyingPriceHistoryByProduct } from './product-pricing'

export async function getCheckoutStockCosts(products: Product[]): Promise<CheckoutStockCosts> {
  const tracked = products.filter(({ trackStock }) => trackStock)
  const { histories, prices } = await getBuyingPriceHistoryByProduct(tracked)
  const estimates = buyingEstimates(prices)
  const costs: CheckoutStockCosts = Object.fromEntries(tracked.map((product) => [product.id, {
    lots: [],
    prices: estimates[product.id],
    purchaseHistory: histories.get(product.id)?.snapshot(),
    fallback: null,
    unitFallbacks: Object.fromEntries(stockUnits(product).flatMap((unit) => {
      const fallback = stockFallback(unit)
      return unit.sell && fallback ? [[unit.key, fallback]] : []
    })),
  }]))
  if (!tracked.length) return costs

  const payload = await getPayload({ config })
  const stockedIds = tracked.filter(({ stockOnHand }) => (stockOnHand ?? 0) > 0).map(({ id }) => id)
  if (stockedIds.length) {
    const { docs: lots } = await payload.find({
      collection: 'stock-movements', depth: 0, pagination: false, sort: 'sequence',
      where: { product: { in: stockedIds }, remainingPieces: { greater_than: 0 } },
      select: { product: true, remainingPieces: true, remainingCostMinor: true, kind: true,
        costMinor: true, estimatedPieces: true, countCostSource: true },
    })
    for (const lot of lots) {
      const id = typeof lot.product === 'string' ? lot.product : lot.product.id
      costs[id].lots.push({ remainingPieces: lot.remainingPieces, remainingCostMinor: lot.remainingCostMinor,
        unpriced: isUnpricedCount(lot) })
    }
  }

  const pending = new Set(tracked.filter(({ lastStockUnitCostMinor }) => lastStockUnitCostMinor != null).map(({ id }) => id))
  const purchasedIds = [...pending]
  for (let page = 1; pending.size; page++) {
    const result = await payload.find({
      collection: 'stock-movements', depth: 0, limit: 100, page, sort: ['-sequence', 'id'],
      where: { product: { in: purchasedIds }, kind: { equals: 'purchase' } },
      select: { product: true, quantityPieces: true, costMinor: true },
    })
    for (const { product, quantityPieces, costMinor } of result.docs) {
      const id = typeof product === 'string' ? product : product.id
      if (pending.delete(id)) costs[id].fallback = { pieces: quantityPieces, costMinor }
    }
    if (!result.hasNextPage) break
  }
  return costs
}
