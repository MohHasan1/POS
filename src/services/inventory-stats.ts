import type { MarketProfile } from '@/lib/market'
import { filterInventory, type InventoryFilter, type InventoryLot, type InventoryRow, valueInventoryProduct } from '@/lib/inventory-stats'

import { getProductCategories } from './product-categories'
import { getProductBuyingEstimates } from './product-pricing'
import { getShopSettings, marketContextFromSettings } from './settings'
import { withStockTransaction, type StockRequest } from './stock-ledger'

async function readInventorySnapshot(req: StockRequest, market: MarketProfile, productId?: string) {
  const { payload } = req
  const categories = await getProductCategories(req)
  const rows: InventoryRow[] = []
  for (let page = 1; ; page++) {
    const result = await payload.find({
      collection: 'products', req, depth: 0, limit: 100, page, sort: 'id',
      where: productId ? { id: { equals: productId } } : undefined,
    })
    const ids = result.docs.filter(({ trackStock }) => trackStock).map(({ id }) => id)
    const byProduct = new Map<string, InventoryLot[]>()
    // Count-history deletion only changes display visibility. Every remaining lot
    // participates in this valuation, including adjustments removed from history.
    for (let lotPage = 1; ids.length; lotPage++) {
      const lots = await payload.find({
        collection: 'stock-movements', req, depth: 0, limit: 100, page: lotPage, sort: 'id',
        where: { product: { in: ids }, remainingPieces: { greater_than: 0 } },
        select: { product: true, kind: true, costMinor: true, remainingPieces: true, remainingCostMinor: true, estimatedPieces: true, countCostSource: true },
      })
      for (const lot of lots.docs) {
        const id = typeof lot.product === 'string' ? lot.product : lot.product.id
        const productLots = byProduct.get(id) ?? []
        productLots.push(lot)
        byProduct.set(id, productLots)
      }
      if (!lots.hasNextPage) break
    }
    rows.push(...result.docs.map((product) => valueInventoryProduct(product, byProduct.get(product.id) ?? [], market)))
    if (!result.hasNextPage) break
  }
  return { rows, categories }
}

export async function getInventorySnapshot(market: MarketProfile, productId?: string) {
  return withStockTransaction((req) => readInventorySnapshot(req, market, productId))
}

export async function getInventoryReport(filter: InventoryFilter) {
  const settings = await getShopSettings()
  const { profile: market } = marketContextFromSettings(settings)
  return withStockTransaction(async (req) => {
    const { rows, categories } = await readInventorySnapshot(req, market)
    const matching = filterInventory(rows, filter)
    const buyingEstimates = await getProductBuyingEstimates(matching.map(({ product }) => product), req)
    return {
      businessName: settings.sellerNameEnglish || 'QuickPOS',
      generatedAt: new Date().toISOString(),
      market, categories, filter, buyingEstimates,
      totalProducts: rows.length,
      rows: matching,
    }
  })
}
