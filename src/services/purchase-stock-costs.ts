import { proratedMinor } from '@/lib/invoice-credit'
import { moneyRelationId } from '@/lib/money-accounts'
import { checkedStockAmount, proportionalStockCost } from '@/lib/stock'
import type { Invoice, InvoiceCostOverride, StockMovement } from '@/payload-types'

import { findCreditsForInvoices } from './invoice-credit-balances'
import type { StockRequest } from './stock-ledger'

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

function saleLine(invoice: Invoice, movement: StockMovement, movements: StockMovement[]) {
  const product = moneyRelationId(movement.product)
  const sold = movements.filter((row) => row.kind === 'sale' && moneyRelationId(row.invoice) === invoice.id)
  const items = invoice.items.filter((row) => row.stock?.posted && moneyRelationId(row.product) === product)
  const item = items[sold.indexOf(movement)]
  if (!item?.id || item.stock?.pieces !== -movement.quantityPieces || sold.length !== items.length) throw new Error(review)
  return item
}

function correction(
  invoice: Invoice, item: Invoice['items'][number], movement: StockMovement, existing?: InvoiceCostOverride,
): CostChange {
  if (existing && !existing.fromPurchaseCorrection) {
    throw new Error('This sale has a manual cost correction. Review the invoice cost before editing the purchase.')
  }
  return {
    invoiceId: invoice.id, invoiceItemId: item.id!, product: moneyRelationId(movement.product)!,
    unitCostMinor: Math.round(movement.costMinor * 1_000 / item.quantityMilliunits),
    totalCostMinor: movement.costMinor, previousCost: existing?.totalCostMinor ?? item.cost?.totalCostMinor ?? 0,
    existingId: existing?.id,
  }
}

export async function correctedSales(req: StockRequest, movements: StockMovement[], originalCosts: Map<string, number>) {
  const changes: CostChange[] = []
  let profitChange = 0
  // A return may have been resold. Follow it in movement order so the next
  // sale sees its corrected cost, even when there are several returns.
  for (const movement of movements) {
    if (movement.kind !== 'sale' || movement.costMinor === originalCosts.get(movement.id)) continue
    const id = moneyRelationId(movement.invoice)
    if (!id) throw new Error(review)
    const [invoice, notes, overrides] = await Promise.all([
      req.payload.findByID({ collection: 'invoices', id, req, depth: 0 }),
      findCreditsForInvoices(req.payload, [id], req),
      req.payload.find({ collection: 'invoice-cost-overrides', req, depth: 0, pagination: false, where: { invoice: { equals: id } } }),
    ])
    const item = saleLine(invoice, movement, movements)
    const change = correction(invoice, item, movement, overrides.docs.find((row) => row.invoiceItemId === item.id))
    changes.push(change)
    profitChange -= change.totalCostMinor - change.previousCost
    let returned = 0
    for (const note of notes.sort((a, b) => a.issuedAt.localeCompare(b.issuedAt) || a.number.localeCompare(b.number))) {
      const credit = note.items.find((row) => row.invoiceItemId === item.id)
      if (!credit?.restockedPieces) continue
      const lots = movements.filter((row) => row.kind === 'return' && moneyRelationId(row.creditNote) === note.id)
      const items = note.items.filter((row) => row.restockedPieces && moneyRelationId(row.product) === change.product)
      const lot = lots[items.indexOf(credit)]
      if (!lot || lot.quantityPieces !== credit.restockedPieces || lots.length !== items.length) throw new Error(review)
      const next = returned + credit.quantityMilliunits
      const part = (cost: number) => proratedMinor(cost, next, item.quantityMilliunits) - proratedMinor(cost, returned, item.quantityMilliunits)
      profitChange += part(change.totalCostMinor) - part(change.previousCost)
      repriceLot(lot, movements, part(change.totalCostMinor), lot.quantityPieces)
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
