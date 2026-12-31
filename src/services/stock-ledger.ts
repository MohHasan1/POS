import { randomUUID } from 'node:crypto'
import config from '@payload-config'
import { getPayload, type PayloadRequest } from 'payload'

import { stockRateTotal } from '@/lib/stock-cost-rate'
import { isUnpricedCount } from '@/lib/stock-count-cost'
import { allocatedPurchaseCost, checkedStockAmount, maxStockPieces, proportionalStockCost, stockFallback, stockUnits } from '@/lib/stock'
import { moneyRelationId } from '@/lib/money-accounts'
import type { Invoice, MoneyPerson, Product, StockMovement } from '@/payload-types'

export type StockRequest = Pick<PayloadRequest, 'payload' | 'transactionID'>
type PostedMovement = Omit<StockMovement, 'id' | 'createdAt' | 'updatedAt'>
type PreferredPurchase = { id: string; usedPiecesByLot: Map<string, number> }
export type SaleConsumption = { pieces: number; costMinor: number; unpriced: boolean }
type MovementContext = Pick<PostedMovement, 'kind' | 'note' | 'person' | 'personName' | 'purchase' | 'purchaseItemId' |
  'purchaseUnitKey' | 'purchasePiecesPerUnit'> & {
  fallback?: ReturnType<typeof stockFallback>
  preferredPurchase?: PreferredPurchase
  saleConsumption?: SaleConsumption
  retainedPurchasePieces?: number
}

let localWrites: Promise<unknown> = Promise.resolve()

export function withStockTransaction<T>(operation: (req: StockRequest) => Promise<T>) {
  const result = localWrites.then(async () => {
    const payload = await getPayload({ config })
    const transactionID = await payload.db.beginTransaction()
    if (transactionID === null) throw new Error('The database cannot start a stock or sale transaction.')
    try {
      const value = await operation({ payload, transactionID })
      await payload.db.commitTransaction(transactionID)
      return value
    } catch (error) {
      await payload.db.rollbackTransaction(transactionID).catch(() => undefined)
      throw error
    }
  })
  localWrites = result.catch(() => undefined)
  return result
}

export function saleLine(invoice: Invoice, movement: StockMovement, movements: StockMovement[]) {
  const product = moneyRelationId(movement.product)
  const sold = movements.filter((row) => row.kind === 'sale' && moneyRelationId(row.invoice) === invoice.id)
  const items = invoice.items.filter((row) => row.stock?.posted && moneyRelationId(row.product) === product)
  const item = items[sold.indexOf(movement)]
  if (!item?.id || item.stock?.pieces !== -movement.quantityPieces || sold.length !== items.length) throw new Error('The sale cannot be matched to a single invoice line. Review the stock history.')
  return item
}

export function stockPerson(person: MoneyPerson | undefined) {
  return person ? { person: person.id, personName: person.name } : {}
}

export async function getTrackedProduct(id: string, req: StockRequest) {
  const product = await req.payload.findByID({ collection: 'products', id, req, depth: 0, disableErrors: true })
  if (!product?.trackStock || !product.active) throw new Error('Choose an active product with stock tracking enabled.')
  return product
}

export function resolveStockUnit(product: Product, key: string | undefined, purpose: 'sell' | 'buy') {
  const units = stockUnits(product).filter((unit) => unit[purpose])
  const unit = key ? units.find((unit) => unit.key === key) : units[0]
  if (!unit) throw new Error('Choose an available unit for this product.')
  return unit
}

async function consumeLots(req: StockRequest, product: Product, pieces: number,
  fallback: ReturnType<typeof stockFallback>, preferredPurchase?: PreferredPurchase, sale?: SaleConsumption) {
  const allocations: NonNullable<StockMovement['allocations']> = []
  let missingPieces = pieces
  async function takeAvailableLots(preferred?: PreferredPurchase) {
    while (missingPieces > 0) {
      const { docs: lots } = await req.payload.find({
        collection: 'stock-movements', req, depth: 0, limit: 50, sort: 'sequence',
        where: { product: { equals: product.id }, remainingPieces: { greater_than: 0 },
          ...(preferred && { purchase: { equals: preferred.id } }) },
      })
      if (!lots.length) return
      for (const lot of lots) {
        const used = Math.min(missingPieces, lot.remainingPieces)
        const alreadyUsed = preferred?.usedPiecesByLot.get(lot.id) ?? 0
        const cost = preferred
          ? allocatedPurchaseCost(lot.costMinor, lot.quantityPieces, alreadyUsed, used)
          : proportionalStockCost(lot.remainingCostMinor, used, lot.remainingPieces)
        preferred?.usedPiecesByLot.set(lot.id, alreadyUsed + used)
        if (sale && preferred) {
          sale.pieces += used
          sale.costMinor += cost
        }
        if (sale && isUnpricedCount(lot)) sale.unpriced = true
        allocations.push({ lotId: lot.id, pieces: used, costMinor: cost })
        await req.payload.update({
          collection: 'stock-movements', id: lot.id, req, depth: 0,
          data: { remainingPieces: lot.remainingPieces - used, remainingCostMinor: lot.remainingCostMinor - cost },
        })
        missingPieces -= used
        if (!missingPieces) return
      }
    }
  }
  if (preferredPurchase) await takeAvailableLots(preferredPurchase)
  await takeAvailableLots()
  let estimatedCost = 0
  if (missingPieces) {
    const { docs: [latest] } = await req.payload.find({
      collection: 'stock-movements', req, depth: 0, limit: 1, sort: '-sequence',
      where: { product: { equals: product.id }, kind: { equals: 'purchase' } },
    })
    if (sale && !latest && !fallback) sale.unpriced = true
    estimatedCost = latest
      ? proportionalStockCost(latest.costMinor, missingPieces, latest.quantityPieces)
      : fallback ? stockRateTotal(fallback.costMinor, fallback.costSubminor, missingPieces, fallback.pieces) : 0
  }
  const cost = allocations.reduce((sum, entry) => sum + entry.costMinor, estimatedCost)
  return { allocations, estimatedPieces: missingPieces, costMinor: checkedStockAmount(cost) }
}

export async function prepareStockMovement(
  req: StockRequest, product: Product, quantityPieces: number, postedAt: string,
  { fallback = null, preferredPurchase, retainedPurchasePieces, saleConsumption, ...context }: MovementContext,
  incomingCostMinor = 0,
): Promise<PostedMovement> {
  if (req.transactionID == null) throw new Error('Stock changes require a database transaction.')
  const before = product.stockOnHand ?? 0
  const balancePieces = before + quantityPieces
  if (!quantityPieces || !Number.isSafeInteger(quantityPieces) || Math.abs(balancePieces) > maxStockPieces) {
    throw new Error('Enter a valid number of stock pieces.')
  }
  const sequence = (product.stockRevision ?? 0) + 1
  const remainingPieces = quantityPieces > 0 ? retainedPurchasePieces ?? Math.min(quantityPieces, Math.max(0, balancePieces)) : 0
  const consumption = quantityPieces < 0
    ? await consumeLots(req, product, -quantityPieces, fallback, preferredPurchase, saleConsumption)
    : { costMinor: checkedStockAmount(incomingCostMinor) }

  await req.payload.update({
    collection: 'products', id: product.id, req, depth: 0,
    data: {
      stockOnHand: balancePieces,
      stockRevision: sequence,
      ...(context.kind === 'purchase' && {
        lastStockUnitCostMinor: proportionalStockCost(incomingCostMinor, 1, quantityPieces),
      }),
    },
  })
  return {
    ...context, ...consumption, product: product.id, sequence, postedAt, quantityPieces, balancePieces, remainingPieces,
    remainingCostMinor: remainingPieces ? proportionalStockCost(incomingCostMinor, remainingPieces, quantityPieces) : 0,
  }
}

export function saveStockMovement(req: StockRequest, movement: PostedMovement, id: string = randomUUID()) {
  return req.payload.create({ collection: 'stock-movements', req, depth: 0, data: { ...movement, id } })
}
