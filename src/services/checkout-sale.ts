import type { SaleSettlementInput } from '@/lib/money-types'
import type { FinalizeInvoiceInput } from '@/lib/pos-types'
import { checkoutPurchaseSchema, proportionalStockCost, type CheckoutPurchaseInput } from '@/lib/stock'
import type { StockPurchase } from '@/payload-types'

import { findByIdempotencyKey, type FinalizeInvoiceOptions } from './invoices'
import { finalizeInvoiceWithSettlement, type FinalizedSale } from './sale-settlement'
import { getTrackedProduct, resolveStockUnit, withStockTransaction } from './stock-ledger'
import { postStockPurchaseInTransaction } from './stock-purchases'

export async function finalizeCheckoutSale(
  input: FinalizeInvoiceInput, options: Pick<FinalizeInvoiceOptions, 'bankPending' | 'cashAccount'>,
  settlement?: SaleSettlementInput, draft?: CheckoutPurchaseInput,
): Promise<FinalizedSale & { purchase?: StockPurchase }> {
  if (!draft) return finalizeInvoiceWithSettlement(input, options, settlement)

  const purchase = checkoutPurchaseSchema.parse(draft)
  return withStockTransaction(async (req) => {
    const { payload } = req
    const existing = await findByIdempotencyKey(input.idempotencyKey, req)
    if (existing) {
      const { docs: [linked] } = await payload.find({
        collection: 'stock-purchases', req, depth: 0, limit: 1, where: { checkoutInvoice: { equals: existing.id } },
      })
      return { invoice: existing, purchase: linked }
    }

    const salePieces = new Map<string, number>()
    for (const id of new Set(purchase.items.map(({ productId }) => productId))) {
      const soldLines = input.items.filter(({ productId }) => productId === id)
      if (!soldLines.length) throw new Error('Only buy products that are in this sale.')
      const product = await getTrackedProduct(id, req)
      const pieces = soldLines.reduce((sum, line) => {
        if (line.quantityMilliunits % 1_000) throw new Error('Enter a whole quantity for stocked products.')
        const unit = resolveStockUnit(product, line.stockUnitKey, 'sell')
        return sum + unit.pieces * line.quantityMilliunits / 1_000
      }, 0)
      salePieces.set(id, pieces)
    }

    const now = new Date()
    const posted = await postStockPurchaseInTransaction(req, {
      ...purchase,
      items: purchase.items.map((row) => ({ ...row, unitPriceMinor: proportionalStockCost(row.lineTotalMinor, 1, row.quantity) })),
    }, { now, salePieces })
    const sale = await finalizeInvoiceWithSettlement(input, { ...options, issuedAt: now, preferredPurchaseId: posted.id }, settlement, req)
    const linked = await payload.update({ collection: 'stock-purchases', id: posted.id, req, depth: 0,
      data: { checkoutInvoice: sale.invoice.id } })
    return { ...sale, purchase: linked }
  })
}
