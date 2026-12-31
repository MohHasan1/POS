import { z } from 'zod'

import type { Invoice, InvoiceCreditNote } from '@/payload-types'
import { cashAccountSchema, cashAmountSchema, type CashBalances } from './cash'

const line = z.object({
  invoiceItemId: z.string().min(1).max(160),
  quantityMilliunits: z.int().min(1).max(100_000_000).optional(),
  netMinor: cashAmountSchema.positive().optional(),
  restock: z.boolean().optional(),
})

export const invoiceCreditSchema = z.object({
  invoiceId: z.uuid(),
  requestId: z.uuid(),
  kind: z.enum(['return', 'discount', 'reverse', 'replace']),
  reason: z.string().trim().min(1).max(500).regex(/\p{Script=Arabic}/u, 'Enter the credit reason in Arabic.'),
  items: z.array(line).max(500).default([]),
  refundAccount: cashAccountSchema.optional(),
  restockAll: z.boolean().optional(),
  expectedCreditMinor: cashAmountSchema.positive().optional(),
  expectedPaidMinor: cashAmountSchema.nonnegative().optional(),
})

export const invoiceRefundSchema = z.object({
  noteId: z.uuid(),
  requestId: z.uuid(),
  amountMinor: cashAmountSchema.positive(),
  account: cashAccountSchema,
})

export type InvoiceCreditInput = z.input<typeof invoiceCreditSchema>
export type InvoiceRefundInput = z.infer<typeof invoiceRefundSchema>
export type CreditLine = InvoiceCreditNote['items'][number]

export function proratedMinor(total: number, portion: number, whole: number) {
  if (!whole || !portion || !total) return 0
  const divisor = BigInt(whole)
  return Number((BigInt(total) * BigInt(portion) + divisor / 2n) / divisor)
}

export function creditEligible(invoice: Pick<Invoice, 'countryCode' | 'taxMode' | 'invoiceType' | 'entrySource'>) {
  return (invoice.countryCode ?? 'SA') === 'SA' && invoice.taxMode !== 'none' &&
    invoice.entrySource !== 'paperBackfill' && invoice.invoiceType !== 'sales'
}

export function creditableItems(invoice: Pick<Invoice, 'items'>, notes: Pick<InvoiceCreditNote, 'items'>[]) {
  const used = new Map<string, CreditLine[]>()
  for (const note of notes) {
    for (const row of note.items) {
      const existing = used.get(row.invoiceItemId) ?? []
      existing.push(row)
      used.set(row.invoiceItemId, existing)
    }
  }
  return invoice.items.flatMap((item) => {
    if (!item.id) return []
    const previous = used.get(item.id) ?? []
    const remaining = {
      quantity: item.quantityMilliunits - previous.reduce((sum, row) => sum + row.quantityMilliunits, 0),
      net: item.netMinor - previous.reduce((sum, row) => sum + row.netMinor, 0),
      vat: item.vatMinor - previous.reduce((sum, row) => sum + row.vatMinor, 0),
    }
    return [{ item, id: item.id, previous, remaining }]
  })
}

export function calculateCreditItems(
  invoice: Pick<Invoice, 'items'>,
  notes: Pick<InvoiceCreditNote, 'items'>[],
  input: Pick<z.output<typeof invoiceCreditSchema>, 'kind' | 'items' | 'restockAll'>,
  costs = new Map<string, number>(),
  commissions = new Map<string, number>(),
  stockCosts = new Map<string, number>(),
): CreditLine[] {
  const available = creditableItems(invoice, notes)
  const full = input.kind === 'reverse' || input.kind === 'replace'
  const rows = full ? available.filter(({ remaining }) => remaining.quantity > 0 || remaining.net > 0)
    .map(({ id }) => ({ invoiceItemId: id, restock: input.kind === 'replace' || input.restockAll !== false } as z.infer<typeof line>)) : input.items
  const ids = new Set(rows.map(({ invoiceItemId }) => invoiceItemId))
  if (!rows.length || ids.size !== rows.length || (full && input.items.length)) {
    throw new Error('Choose at least one original invoice line and list it only once.')
  }

  return rows.map((row) => {
    const selected = available.find(({ id }) => id === row.invoiceItemId)
    if (!selected) throw new Error('The selected line is missing from this invoice.')
    const { item, id, remaining, previous } = selected
    const quantity = full ? remaining.quantity : input.kind === 'return' ? row.quantityMilliunits ?? 0 : 0
    const net = full ? remaining.net : input.kind === 'discount' ? row.netMinor ?? 0
      : proratedMinor(remaining.net, quantity, remaining.quantity)
    if (quantity > remaining.quantity || net > remaining.net ||
        (input.kind === 'return' && !quantity) || (input.kind === 'discount' && !net) ||
        (item.stock && quantity % 1_000)) {
      throw new Error('Credit amounts and units must fit the uncredited part of each line.')
    }
    const vat = full || (quantity > 0 && quantity === remaining.quantity) ? remaining.vat
      : proratedMinor(remaining.vat, net, remaining.net)
    const restockedPieces = row.restock && quantity && item.stock?.posted
      ? quantity * (item.stock.piecesPerUnit ?? 1) / 1_000 : 0
    if (!Number.isSafeInteger(restockedPieces)) throw new Error('Return a whole number of stock pieces.')
    const costQuantity = restockedPieces || (full && row.restock && !item.stock) ? quantity : 0
    const priorCostQuantity = previous.reduce((sum, credit) =>
      sum + (credit.restockedPieces || (!item.stock && credit.directCostMinor != null) ? credit.quantityMilliunits : 0), 0)
    const costPart = (cost: number) =>
      proratedMinor(cost, priorCostQuantity + costQuantity, item.quantityMilliunits) -
      proratedMinor(cost, priorCostQuantity, item.quantityMilliunits)
    const totalCost = costs.get(id) ?? item.cost?.totalCostMinor
    const commission = commissions.get(id) ?? item.commission?.amountMinor ?? 0
    const creditedNet = item.netMinor - remaining.net
    const commissionThrough = item.netMinor > 0 ? proratedMinor(commission, creditedNet + net, item.netMinor)
      : proratedMinor(commission, item.quantityMilliunits - remaining.quantity + quantity, item.quantityMilliunits)
    return {
      invoiceItemId: id,
      product: typeof item.product === 'string' ? item.product : item.product?.id,
      quantityMilliunits: quantity,
      restockedPieces,
      netMinor: net,
      vatMinor: vat,
      totalMinor: net + vat,
      directCostMinor: costQuantity && totalCost != null ? costPart(totalCost) : undefined,
      stockCostMinor: restockedPieces ? costPart(stockCosts.get(id) ?? item.cost?.stockCostMinor ?? totalCost ?? 0) : 0,
      commissionMinor: commissionThrough -
        previous.reduce((sum, credit) => sum + credit.commissionMinor, 0),
    }
  })
}

export function creditCollectionMinor(base: number, notes: Pick<InvoiceCreditNote, 'collectionMinor'>[]) {
  return Math.max(0, base - notes.reduce((sum, note) => sum + note.collectionMinor, 0))
}

const fundingAmounts = z.object({ cashMinor: z.int(), bankMinor: z.int() })
const fundingSchema = z.object({
  setAside: fundingAmounts,
  carried: fundingAmounts,
  carryVat: fundingAmounts,
  retainedVatDelta: fundingAmounts,
  refundVat: fundingAmounts,
  replacementExcludedVatMinor: z.int().nonnegative().default(0),
})

export function readCreditFunding(note: Pick<InvoiceCreditNote, 'funding'>) {
  const zero: CashBalances = { cashMinor: 0, bankMinor: 0 }
  const result = fundingSchema.safeParse(note.funding)
  return result.success ? result.data : {
    setAside: zero, carried: zero, carryVat: zero, retainedVatDelta: zero, refundVat: zero, replacementExcludedVatMinor: 0,
  }
}
