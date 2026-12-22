import { randomUUID } from 'node:crypto'
import config from '@payload-config'
import { getPayload, type Where } from 'payload'

import { checkedStockAmount } from '@/lib/stock'
import { countCostCorrectionSchema, countPriceUnits, countValue, isLegacyUnpricedCount, isUnpricedCount, resolveCountPrice,
  type CountCostCorrectionInput, type CountPrice, type MissingCountCostRow } from '@/lib/stock-count-cost'
import type { Product, StockMovement } from '@/payload-types'
import { getProductBuyingEstimates } from './product-pricing'
import { withStockTransaction, type StockRequest } from './stock-ledger'

const missingCountFilter: Where = {
  kind: { equals: 'count' }, quantityPieces: { greater_than: 0 }, remainingPieces: { greater_than: 0 },
  or: [
    { countCostSource: { equals: 'unpriced' } },
    { and: [{ countCostSource: { exists: false } }, { costMinor: { equals: 0 } },
      { or: [{ estimatedPieces: { exists: false } }, { estimatedPieces: { greater_than: 0 } }] }] },
  ],
}

function savedCountUnit(product: Product, lot: StockMovement) {
  return countPriceUnits(product).find(({ key }) => key === lot.countCostUnitKey)?.key
}

export async function getMissingCountCosts(page: number, productId?: string) {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'stock-movements', depth: 1, limit: 20, page, sort: ['-postedAt', 'id'],
    where: { and: [missingCountFilter, ...(productId ? [{ product: { equals: productId } }] : [])] },
  })
  const products = [...new Map(result.docs.flatMap(({ product }) =>
    typeof product === 'string' ? [] : [[product.id, product] as const])).values()]
  const estimates = await getProductBuyingEstimates(products)
  const rows: MissingCountCostRow[] = result.docs.flatMap((lot) => typeof lot.product === 'string' ? [] : [{
    lot, product: lot.product, price: resolveCountPrice(lot.product, estimates[lot.product.id] ?? {}, savedCountUnit(lot.product, lot)),
  }])
  return { rows, totalPages: result.totalPages, totalDocs: result.totalDocs }
}

async function applyCountCost(req: StockRequest, lot: StockMovement, price: CountPrice, id: string, note?: string) {
  const product = typeof lot.product === 'string' ? lot.product : lot.product.id
  const newCostMinor = checkedStockAmount(countValue(price, lot.remainingPieces))
  const previousCostMinor = lot.remainingCostMinor
  const correction = await req.payload.create({
    collection: 'stock-cost-corrections', req, depth: 0,
    data: { id, product, lotId: lot.id, postedAt: new Date().toISOString(),
      remainingPieces: lot.remainingPieces, previousCostMinor, newCostMinor, source: price.source,
      unitName: price.unitName, piecesPerUnit: price.pieces, unitCostMinor: price.amountMinor, unitCostSubminor: price.amountSubminor, note },
  })
  await req.payload.update({
    collection: 'stock-movements', req, depth: 0, id: lot.id,
    data: {
      costMinor: checkedStockAmount(lot.costMinor - previousCostMinor + newCostMinor),
      remainingCostMinor: newCostMinor, countCostSource: price.source, countCostUnitKey: price.unitKey,
      estimatedPieces: price.source === 'manual' ? 0 : lot.remainingPieces,
    },
  })
  return correction
}

export async function fillUnpricedCountStock(req: StockRequest, product: Product) {
  const { docs } = await req.payload.find({
    collection: 'stock-movements', req, depth: 0, pagination: false,
    where: { and: [missingCountFilter, { product: { equals: product.id } }] },
  })
  const pending = docs.filter((lot) => !isLegacyUnpricedCount(lot))
  if (!pending.length) return
  const estimates = await getProductBuyingEstimates([product], req)
  for (const lot of pending) {
    const price = resolveCountPrice(product, estimates[product.id] ?? {}, savedCountUnit(product, lot))
    if (price) await applyCountCost(req, lot, price, randomUUID())
  }
}

export async function correctCountCosts(inputs: CountCostCorrectionInput[], missingOnly = false) {
  if (!inputs.length || inputs.length > 100) throw new Error('Choose up to 100 count adjustments.')
  const corrections = inputs.map((input) => countCostCorrectionSchema.parse(input))
  if (new Set(corrections.map(({ movementId }) => movementId)).size !== corrections.length ||
    new Set(corrections.map(({ id }) => id)).size !== corrections.length) throw new Error('Choose each count only once.')
  return withStockTransaction(async (req) => {
    const { payload } = req
    const result = []
    const products = new Map<string, Product>()
    for (const { productId } of corrections) {
      if (!products.has(productId)) products.set(productId, await payload.findByID({ collection: 'products', req, depth: 0, id: productId }))
    }
    const estimates = await getProductBuyingEstimates([...products.values()], req)
    for (const input of corrections) {
      const existing = await payload.findByID({ collection: 'stock-cost-corrections', req, depth: 0, id: input.id, disableErrors: true })
      if (existing) {
        if (existing.lotId !== input.movementId) throw new Error('This correction was already recorded for another count.')
        result.push(existing)
        continue
      }
      const lot = await payload.findByID({ collection: 'stock-movements', req, depth: 0, id: input.movementId, disableErrors: true })
      const product = products.get(input.productId)!
      if (!lot || lot.product !== product.id || lot.kind !== 'count' || lot.quantityPieces <= 0 || lot.remainingPieces <= 0 ||
        (missingOnly && !isUnpricedCount(lot))) throw new Error('This count is no longer available for correction. Refresh and try again.')
      if (lot.remainingPieces !== input.expectedRemainingPieces || lot.remainingCostMinor !== input.expectedRemainingCostMinor) {
        throw new Error('The remaining stock changed. Refresh and review the correction.')
      }
      const price = resolveCountPrice(product, estimates[product.id] ?? {}, input.unitKey, input.manualMinor, input.manualSubminor)
      if (!price || countValue(price, lot.remainingPieces) !== input.expectedNewCostMinor) {
        throw new Error('The buying price changed or is missing. Refresh and review the correction.')
      }
      result.push(await applyCountCost(req, lot, price, input.id, input.note))
    }
    return result
  })
}

export async function getCountCostCorrections(productId: string, page: number) {
  const payload = await getPayload({ config })
  return payload.find({ collection: 'stock-cost-corrections', depth: 0, limit: 20, page,
    sort: ['-postedAt', '-id'], where: { product: { equals: productId } } })
}
