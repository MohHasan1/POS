import { saleBuyingCost } from '@/lib/checkout-cost'
import { BuyingPriceHistory } from '@/lib/product-pricing'
import { proratedMinor } from '@/lib/invoice-credit'
import { moneyRelationId } from '@/lib/money-accounts'
import { checkedStockAmount, proportionalStockCost } from '@/lib/stock'
import type { Invoice, InvoiceCostOverride, StockMovement } from '@/payload-types'

import { findCreditsForInvoices } from './invoice-credit-balances'
import { saleLine, type StockRequest } from './stock-ledger'

export type CostChange = {
  invoiceId: string
  invoiceItemId: string
  product: string
  unitCostMinor: number
  totalCostMinor: number
  previousCost: number
  existingId?: string
}

const review = 'This stock history needs review. The sale or return cannot be matched to a single invoice line.'

// Preserve the original lot allocations, including mixed purchases. Reprice only
// the pieces that came from the corrected lot, carrying the rounding remainder forward.
export function repriceLot(lot: StockMovement, movements: StockMovement[], costMinor: number, quantity: number) {
  const uses = movements.flatMap((movement) => (movement.allocations ?? [])
    .filter(({ lotId }) => lotId === lot.id).map((allocation) => ({ movement, allocation })))
  const used = uses.reduce((sum, { allocation }) => sum + allocation.pieces, 0)
  const absorbed = lot.quantityPieces - lot.remainingPieces - used
  if (absorbed < 0 || (absorbed && quantity !== lot.quantityPieces)) {
    throw new Error('This purchase covered an earlier stock shortage. Review the count before changing its quantity.')
  }
  if (quantity < used) throw new Error('The corrected quantity must cover the pieces already used.')
  if (lot.costMinor === costMinor && lot.quantityPieces === quantity) return
  let pieces = quantity - absorbed
  let cost = proportionalStockCost(costMinor, pieces, quantity)
  for (const { movement, allocation } of uses) {
    const next = proportionalStockCost(cost, allocation.pieces, pieces)
    movement.costMinor = checkedStockAmount(movement.costMinor + next - allocation.costMinor)
    allocation.costMinor = next
    pieces -= allocation.pieces
    cost -= next
  }
  lot.quantityPieces = quantity
  lot.remainingPieces = pieces
  lot.costMinor = costMinor
  lot.remainingCostMinor = cost
}

function correction(
  invoice: Invoice, item: Invoice['items'][number], movement: StockMovement, totalCostMinor: number, existing?: InvoiceCostOverride,
): CostChange {
  if (existing && !existing.fromPurchaseCorrection) {
    throw new Error('This sale has a manual cost correction. Review the invoice cost before editing the purchase.')
  }
  return {
    invoiceId: invoice.id, invoiceItemId: item.id!, product: moneyRelationId(movement.product)!,
    unitCostMinor: Math.round(totalCostMinor * 1_000 / item.quantityMilliunits),
    totalCostMinor, previousCost: existing?.totalCostMinor ?? item.cost?.totalCostMinor ?? 0,
    existingId: existing?.id,
  }
}

async function correctedSaleCost(
  req: StockRequest, item: Invoice['items'][number], movement: StockMovement,
  history: BuyingPriceHistory, lots: Map<string, StockMovement>,
) {
  const source = item.cost?.source
  if (source === 'fallback' || source === 'configured' || source === 'missing') return
  if (!source || source === 'stock') return movement.costMinor

  const pieces = -movement.quantityPieces
  const piecesPerUnit = item.stock?.piecesPerUnit ?? 1
  const rate = history.estimate(item.stock?.unitKey ?? '', piecesPerUnit)
  if (source !== 'purchase') {
    return saleBuyingCost(rate, pieces, piecesPerUnit)?.amountMinor
  }

  const { docs: [purchase] } = await req.payload.find({
    collection: 'stock-purchases', req, depth: 0, limit: 1,
    where: { checkoutInvoice: { equals: moneyRelationId(movement.invoice) } }, select: { id: true },
  })
  if (!purchase) throw new Error(review)
  const direct = { pieces: 0, costMinor: 0 }
  for (const allocation of movement.allocations ?? []) {
    const lot = lots.get(allocation.lotId)
    if (lot && moneyRelationId(lot.purchase) === purchase.id) {
      direct.pieces += allocation.pieces
      direct.costMinor += allocation.costMinor
    }
  }
  return saleBuyingCost(rate, pieces, piecesPerUnit, undefined, direct)?.amountMinor
}

export async function correctedSales(req: StockRequest, movements: StockMovement[], originalCosts: Map<string, number>,
  purchaseId: string) {
  const changes: CostChange[] = []
  let profitChange = 0
  const history = new BuyingPriceHistory()
  const lots = new Map(movements.map((row) => [row.id, row]))
  let afterCorrectedPurchase = false
  // Replay in posting order. A corrected purchase can affect a later weighted
  // price even when that sale consumed an older lot.
  for (const movement of movements) {
    if (movement.kind === 'purchase') {
      if (moneyRelationId(movement.purchase) === purchaseId) afterCorrectedPurchase = true
      const size = movement.purchasePiecesPerUnit ?? 1
      history.add(movement.purchaseUnitKey ?? '', size, movement.quantityPieces / size, movement.costMinor)
      continue
    }
    if (movement.kind !== 'sale') continue
    const stockChanged = movement.costMinor !== originalCosts.get(movement.id)
    if (!stockChanged && !afterCorrectedPurchase) continue
    const id = moneyRelationId(movement.invoice)
    if (!id) throw new Error(review)
    const invoice = await req.payload.findByID({ collection: 'invoices', id, req, depth: 0 })
    const item = saleLine(invoice, movement, movements)
    const weighted = ['sameUnit', 'allPurchases', 'purchase'].includes(item.cost?.source ?? '')
    if (!stockChanged && !weighted) continue
    const [notes, overrides] = await Promise.all([
      findCreditsForInvoices(req.payload, [id], req),
      req.payload.find({ collection: 'invoice-cost-overrides', req, depth: 0, pagination: false, where: { invoice: { equals: id } } }),
    ])
    const existing = overrides.docs.find((row) => row.invoiceItemId === item.id)
    const previous = existing?.totalCostMinor ?? item.cost?.totalCostMinor ?? 0
    const corrected = await correctedSaleCost(req, item, movement, history, lots)
    const current = corrected ?? previous
    if (current !== previous) {
      changes.push(correction(invoice, item, movement, checkedStockAmount(current), existing))
      profitChange -= current - previous
    }

    let returned = 0
    for (const note of notes.sort((a, b) => a.issuedAt.localeCompare(b.issuedAt) || a.number.localeCompare(b.number))) {
      const credit = note.items.find((row) => row.invoiceItemId === item.id)
      if (!credit?.restockedPieces) continue
      const returns = movements.filter((row) => row.kind === 'return' && moneyRelationId(row.creditNote) === note.id)
      const items = note.items.filter((row) => row.restockedPieces && moneyRelationId(row.product) === moneyRelationId(movement.product))
      const lot = returns[items.indexOf(credit)]
      if (!lot || lot.quantityPieces !== credit.restockedPieces || returns.length !== items.length) throw new Error(review)
      const next = returned + credit.quantityMilliunits
      const part = (cost: number) => proratedMinor(cost, next, item.quantityMilliunits) - proratedMinor(cost, returned, item.quantityMilliunits)
      profitChange += part(current) - part(previous)
      if (stockChanged) repriceLot(lot, movements, part(movement.costMinor), lot.quantityPieces)
      returned = next
    }
  }
  return { changes, profitChange }
}

export async function saveCorrectedSales(req: StockRequest, changes: CostChange[], number: string) {
  for (const change of changes) {
    const data = {
      invoice: change.invoiceId, invoiceItemId: change.invoiceItemId, product: change.product,
      unitCostMinor: change.unitCostMinor, totalCostMinor: change.totalCostMinor,
      fromPurchaseCorrection: true, note: number,
    }
    if (change.existingId) {
      await req.payload.update({ collection: 'invoice-cost-overrides', req, depth: 0, id: change.existingId, data })
    } else {
      await req.payload.create({ collection: 'invoice-cost-overrides', req, depth: 0, data })
    }
  }
}
