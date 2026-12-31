import { randomUUID } from 'node:crypto'

import { moneyRelationId } from '@/lib/money-accounts'
import { maxStockPieces, proportionalStockCost } from '@/lib/stock'
import { purchaseStockCost } from '@/lib/stock-charges'
import type { Product, StockMovement, StockPurchase } from '@/payload-types'

import { correctedSales, repriceLot, saveCorrectedSales } from './purchase-stock-costs'
import type { StockRequest } from './stock-ledger'

type Item = StockPurchase['items'][number]
type History = { product: Product; movements: StockMovement[] }
const pieces = (item: Item) => item.quantity * item.piecesPerUnit
const review = 'The recorded stock cannot be matched to the purchase lines. Review stock history before correcting it.'

function matchLots(items: Item[], lots: StockMovement[]) {
  const matched = new Map<string, StockMovement>()
  if (lots.some((lot) => !lot.purchaseItemId) && new Set(items.map(pieces)).size < items.length) throw new Error(review)
  const unlinked = lots.filter((lot) => !lot.purchaseItemId)
  for (const item of items) {
    const lot = lots.find((row) => row.purchaseItemId === item.id) ?? unlinked.shift()
    if (!item.id || !lot || lot.quantityPieces !== pieces(item) || lot.costMinor !== purchaseStockCost(item)) {
      throw new Error(review)
    }
    matched.set(item.id, lot)
  }
  if (matched.size !== lots.length) throw new Error(review)
  return matched
}

function reviseLots(history: History, purchase: StockPurchase, updated: StockPurchase) {
  const { product, movements } = history
  const matchesProduct = (item: Item) => moneyRelationId(item.product) === product.id
  const oldItems = purchase.items.filter(matchesProduct)
  const newItems = updated.items.filter(matchesProduct)
  const lots = movements.filter((row) => moneyRelationId(row.purchase) === purchase.id)
  const matched = matchLots(oldItems, lots)
  const removed = new Set<string>()
  const inserted: StockMovement[] = []
  const originalCosts = new Map(movements.map(({ id, costMinor }) => [id, costMinor]))
  const original = new Map(movements.map((row) => [row.id, JSON.stringify(row)]))
  const before = product.stockOnHand ?? 0
  const initial = movements.length ? movements[0].balancePieces - movements[0].quantityPieces : before
  if (movements.length && movements.at(-1)?.balancePieces !== before) throw new Error(review)
  const oldValue = movements.reduce((sum, row) => sum + row.remainingCostMinor, 0)

  for (const item of oldItems) {
    const lot = matched.get(item.id!)!
    const replacement = newItems.find((row) => row.id === item.id && row.unitKey === item.unitKey)
    if (!replacement) {
      if (lot.remainingPieces !== lot.quantityPieces) throw new Error('A used purchase line cannot be removed or changed to a different unit.')
      removed.add(lot.id)
      matched.delete(item.id!)
      continue
    }
    repriceLot(lot, movements, purchaseStockCost(replacement), pieces(replacement))
    lot.purchaseItemId = replacement.id
    lot.purchaseUnitKey = replacement.unitKey
    lot.purchasePiecesPerUnit = replacement.piecesPerUnit
    lot.person = updated.supplier
    lot.personName = updated.supplierName
  }
  for (const item of newItems) {
    if (matched.has(item.id!)) continue
    const quantity = pieces(item)
    const cost = purchaseStockCost(item)
    inserted.push({
      id: randomUUID(), purchase: purchase.id, product: product.id, purchaseItemId: item.id, kind: 'purchase',
      purchaseUnitKey: item.unitKey, purchasePiecesPerUnit: item.piecesPerUnit,
      person: updated.supplier, personName: updated.supplierName, postedAt: purchase.postedAt,
      createdAt: purchase.createdAt, updatedAt: purchase.updatedAt, sequence: 0, balancePieces: 0,
      quantityPieces: quantity, remainingPieces: quantity, costMinor: cost, remainingCostMinor: cost,
    })
  }
  const kept = movements.filter((row) => !removed.has(row.id))
  const insertion = kept.findIndex(({ postedAt }) => postedAt > purchase.postedAt)
  kept.splice(insertion < 0 ? kept.length : insertion, 0, ...inserted)
  let balance = initial
  for (const row of kept) {
    balance += row.quantityPieces
    if (Math.abs(balance) > maxStockPieces) throw new Error('The corrected stock quantity is too large.')
    row.balancePieces = balance
  }
  const onHand = before + newItems.reduce((sum, line) => sum + pieces(line), 0) - oldItems.reduce((sum, line) => sum + pieces(line), 0)
  if (balance !== onHand || kept.reduce((sum, row) => sum + row.remainingPieces, 0) !== Math.max(onHand, 0)) {
    throw new Error('This correction would conflict with a stock shortage or count. Review the product history first.')
  }
  const last = kept.filter(({ kind }) => kind === 'purchase').at(-1)
  const lastStockUnitCostMinor = last ? proportionalStockCost(last.costMinor, 1, last.quantityPieces) : null
  return { kept, removed, inserted, originalCosts, original, before, onHand, oldValue, lastStockUnitCostMinor }
}

export async function planPurchaseStock(req: StockRequest, purchase: StockPurchase, updated: StockPurchase) {
  const ids = [...new Set([...purchase.items, ...updated.items].map(({ product }) => moneyRelationId(product)!))]
  const plans = []
  for (const id of ids) {
    const [product, { docs: movements }] = await Promise.all([
      req.payload.findByID({ collection: 'products', id, req, depth: 0 }),
      req.payload.find({ collection: 'stock-movements', req, depth: 0, pagination: false, sort: 'sequence',
        where: { product: { equals: id } } }),
    ])
    const revision = reviseLots({ product, movements }, purchase, updated)
    const { changes, profitChange } = await correctedSales(req, revision.kept, revision.originalCosts, purchase.id)
    const value = revision.kept.reduce((sum, row) => sum + row.remainingCostMinor, 0)
    plans.push({ ...revision, product, changes, profitChange, value })
  }
  return plans
}

export async function applyPurchaseStock(req: StockRequest, plans: Awaited<ReturnType<typeof planPurchaseStock>>, number: string) {
  for (const plan of plans) {
    const { product, kept, removed, original, inserted, onHand, lastStockUnitCostMinor } = plan
    for (const id of removed) await req.payload.delete({ collection: 'stock-movements', id, req, depth: 0 })
    // Shift later rows from the end to keep the unique product/sequence index valid.
    const newIds = new Set(inserted.map(({ id }) => id))
    let sequence = product.stockRevision ?? 0
    if (inserted.length) {
      const start = kept.findIndex(({ id }) => newIds.has(id))
      const first = kept[start - 1]?.sequence ?? 0
      for (let i = kept.length - 1; i >= start; i--) {
        const row = kept[i]
        row.sequence = first + i - start + 1
        if (!newIds.has(row.id)) await req.payload.update({
          collection: 'stock-movements', req, depth: 0, id: row.id, data: { sequence: row.sequence },
        })
      }
      sequence = Math.max(sequence, kept.at(-1)!.sequence)
    }
    for (const row of kept) {
      if (original.get(row.id) === JSON.stringify(row)) continue
      const { id, createdAt, updatedAt, ...data } = row
      if (newIds.has(id)) {
        await req.payload.create({ collection: 'stock-movements', req, depth: 0, data: { ...data, id, createdAt, updatedAt } })
      } else {
        await req.payload.update({ collection: 'stock-movements', req, depth: 0, id, data })
      }
    }
    await req.payload.update({
      collection: 'products', req, depth: 0, id: product.id,
      data: { stockOnHand: onHand, lastStockUnitCostMinor, stockRevision: sequence + 1 },
    })
    await saveCorrectedSales(req, plan.changes, number)
  }
}
