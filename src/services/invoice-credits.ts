import config from '@payload-config'
import { getPayload } from 'payload'

import { cashDeltas, type CashAccount, type CashBalances } from '@/lib/cash'
import { todayDateInput } from '@/lib/calendar'
import { calculateCreditItems, creditableItems, creditEligible, invoiceCreditSchema, invoiceRefundSchema, proratedMinor, readCreditFunding, type InvoiceCreditInput, type InvoiceRefundInput } from '@/lib/invoice-credit'
import { invoiceNumberPrefix, nextInvoiceNumber } from '@/lib/invoice-number'
import { getDocumentMarket, MARKET_PROFILES } from '@/lib/market'
import { minorToDecimal } from '@/lib/money'
import { invoiceCollectionAmount, moneyRelationId } from '@/lib/money-accounts'
import type { SaleSettlementInput } from '@/lib/money-types'
import type { FinalizeInvoiceInput } from '@/lib/pos-types'
import { toSaudiISOString } from '@/lib/saudi-time'
import { encodeZatcaQr } from '@/lib/zatca-qr'
import type { Invoice, InvoiceCreditNote, InvoiceRefund } from '@/payload-types'

import { postInvoiceReceipt } from './cash-postings'
import { findCreditsForInvoices, getRefundsForNotes } from './invoice-credit-balances'
import { allocateCreditTender, getCreditTender, settleCreditFunding } from './invoice-credit-tenders'
import { finalizeInvoice, findByIdempotencyKey } from './invoices'
import { createMoneyAccount, createMoneyPaymentInTransaction } from './money'
import { prepareStockMovement, saleLine, saveStockMovement, withStockTransaction, type StockRequest } from './stock-ledger'

async function readInvoice(invoiceId: string, req: Pick<StockRequest, 'payload'> & Partial<StockRequest>) {
  const invoice = await req.payload.findByID({ collection: 'invoices', id: invoiceId, depth: 0, req, disableErrors: true })
  if (!invoice || !creditEligible(invoice)) throw new Error('Choose an issued Saudi tax invoice.')
  return invoice
}

export async function getInvoiceCreditContext(invoice: Invoice) {
  const payload = await getPayload({ config })
  const notes = await findCreditsForInvoices(payload, [invoice.id])
  const issued = notes.filter(({ invoice: original }) => moneyRelationId(original) === invoice.id)
  const [refunds, tender] = await Promise.all([
    getRefundsForNotes(payload, issued.map(({ id }) => id)),
    getCreditTender(invoice, notes, { payload }),
  ])
  return {
    notes: issued,
    refunds,
    replaces: notes.find(({ replacement }) => moneyRelationId(replacement) === invoice.id),
    available: creditableItems(invoice, issued),
    tender: { paidMinor: tender.paidAvailable, remainingMinor: tender.collectible - tender.paidAvailable,
      vatExcluded: tender.vatExcluded, verified: tender.verified, personId: moneyRelationId(tender.account?.person) },
  }
}

export type InvoiceCreditContext = Awaited<ReturnType<typeof getInvoiceCreditContext>>

async function getNumber(req: StockRequest, now: Date) {
  const prefix = invoiceNumberPrefix(now, MARKET_PROFILES.SA, 'CN')
  const { totalDocs } = await req.payload.count({
    collection: 'invoice-credit-notes', req,
    where: { number: { like: prefix } },
  })
  return nextInvoiceNumber(now, totalDocs ? `${prefix}${totalDocs}` : undefined, MARKET_PROFILES.SA, 'CN')
}

async function valuation(invoice: Invoice, req: StockRequest) {
  const where = { invoice: { equals: invoice.id } }
  const [{ docs: cost }, { docs: commission }, { docs: products }] = await Promise.all([
    req.payload.find({ collection: 'invoice-cost-overrides', req, depth: 0, pagination: false, where }),
    req.payload.find({ collection: 'employee-commission-overrides', req, depth: 0, pagination: false, where }),
    req.payload.find({ collection: 'products', req, depth: 0, pagination: false, select: { unitCostMinor: true },
      where: { id: { in: [...new Set(invoice.items.flatMap(({ product }) => moneyRelationId(product) ?? []))] } } }),
  ])
  const productCosts = new Map(products.map(({ id, unitCostMinor }) => [id, unitCostMinor ?? 0]))
  const costs = new Map(cost.map(({ invoiceItemId, totalCostMinor }) => [invoiceItemId, totalCostMinor]))
  for (const item of invoice.items) {
    const unit = productCosts.get(moneyRelationId(item.product) ?? '')
    if (item.id && !costs.has(item.id) && item.cost?.source !== 'missing' && item.cost?.totalCostMinor == null && unit != null) {
      costs.set(item.id, proratedMinor(unit, item.quantityMilliunits, 1_000))
    }
  }
  const stockCosts = new Map<string, number>()
  if (invoice.items.some((item) => item.stock?.posted && item.cost?.stockCostMinor != null)) {
    const { docs } = await req.payload.find({
      collection: 'stock-movements', req, depth: 0, pagination: false, sort: 'sequence',
      where: { ...where, kind: { equals: 'sale' } },
    })
    for (const movement of docs) {
      const item = saleLine(invoice, movement, docs)
      stockCosts.set(item.id!, movement.costMinor)
    }
  }
  return { costs, stockCosts, commissions: new Map(commission.map(({ invoiceItemId, correctedAmountMinor }) => [invoiceItemId, correctedAmountMinor])) }
}

async function refundVatByAccount(
  req: StockRequest, note: InvoiceCreditNote, payments: InvoiceRefund[], cumulativeAmount: number,
): Promise<CashBalances> {
  const balance = readCreditFunding(note).refundVat
  const totalVat = balance.cashMinor + balance.bankMinor
  const allocatedVat = payments.reduce((sum, payment) => sum + payment.vatMinor, 0)
  const cumulativeVat = proratedMinor(totalVat, cumulativeAmount, note.refundDueMinor)
  const vat = Math.max(0, cumulativeVat - allocatedVat)
  if (vat === 0 || balance.cashMinor === 0) return { cashMinor: 0, bankMinor: vat }
  if (balance.bankMinor === 0) return { cashMinor: vat, bankMinor: 0 }

  let cashAllocated = payments.reduce((sum, payment) => sum + (payment.account === 'cash' ? payment.vatMinor : 0), 0)
  for (let offset = 0; offset < payments.length; offset += 150) {
    const { docs } = await req.payload.find({
      collection: 'cash-ledger', req, depth: 0, pagination: false, select: { cashVatMinor: true },
      where: { source: { in: payments.slice(offset, offset + 150).map(({ id }) => `refundVat:${id}`) } },
    })
    // Reconstruct the original account allocation from the saved cross-account VAT movements.
    for (const movement of docs) cashAllocated -= movement.cashVatMinor ?? 0
  }
  const bankAvailable = balance.bankMinor - (allocatedVat - cashAllocated)
  const cashTarget = proratedMinor(balance.cashMinor, cumulativeVat, totalVat) - cashAllocated
  const cashMinor = Math.min(vat, balance.cashMinor - cashAllocated, Math.max(vat - bankAvailable, 0, cashTarget))
  return { cashMinor, bankMinor: vat - cashMinor }
}

async function writeRefund(req: StockRequest, note: InvoiceCreditNote, input: Omit<InvoiceRefundInput, 'noteId'>, now: Date) {
  const { payload } = req
  const { docs: [duplicate] } = await payload.find({
    collection: 'invoice-refunds', req, depth: 0, limit: 1, where: { requestId: { equals: input.requestId } },
  })
  if (duplicate) {
    if (moneyRelationId(duplicate.note) !== note.id) throw new Error('This refund request is already linked to another credit note.')
    return duplicate
  }
  const payments = await getRefundsForNotes(payload, [note.id], req)
  const paidMinor = payments.reduce((sum, payment) => sum + payment.amountMinor, 0)
  if (input.amountMinor > note.refundDueMinor - paidMinor) throw new Error('The refund is greater than the amount still due.')
  const { cashMinor: cashVat, bankMinor: bankVat } = await refundVatByAccount(req, note, payments, paidMinor + input.amountMinor)
  const vatMinor = cashVat + bankVat
  const paidAt = now.toISOString()
  const refund = await payload.create({ collection: 'invoice-refunds', req, depth: 0,
    data: { ...input, note: note.id, paidAt, vatMinor },
  })
  const source = `refund:${refund.id}`
  await payload.create({ collection: 'cash-ledger', req, depth: 0, data: {
    ...cashDeltas(input.account, -input.amountMinor),
    cashVatMinor: input.account === 'cash' ? -vatMinor : 0,
    bankVatMinor: input.account === 'bank' ? -vatMinor : 0,
    kind: 'refund', effectiveAt: paidAt, countryCode: 'SA', currencyCode: 'SAR',
    note: note.number, source, activeSource: source,
  } })
  await postVatAllocation(req, note, paidAt, `refundVat:${refund.id}`, {
    cashMinor: (input.account === 'cash' ? vatMinor : 0) - cashVat,
    bankMinor: (input.account === 'bank' ? vatMinor : 0) - bankVat,
  })
  return refund
}

async function postVatAllocation(req: StockRequest, note: InvoiceCreditNote, effectiveAt: string, source: string, vat: CashBalances) {
  if (!vat.cashMinor && !vat.bankMinor) return
  await req.payload.create({ collection: 'cash-ledger', req, depth: 0, data: {
    kind: 'correction', effectiveAt, countryCode: 'SA', currencyCode: 'SAR',
    cashMinor: 0, bankMinor: 0, cashVatMinor: vat.cashMinor, bankVatMinor: vat.bankMinor,
    note: note.number, source,
  } })
}

export function recordInvoiceRefund(input: InvoiceRefundInput, now = new Date()) {
  const { noteId, ...parsed } = invoiceRefundSchema.parse(input)
  return withStockTransaction(async (req) => {
    const note = await req.payload.findByID({ collection: 'invoice-credit-notes', req, id: noteId, depth: 0 })
    if (now.toISOString() < note.issuedAt) throw new Error('A refund cannot predate its credit note.')
    return writeRefund(req, note, parsed, now)
  })
}

export type InvoiceReplacementInput = {
  invoice: FinalizeInvoiceInput
  cashAccount?: CashAccount
  bankPending?: boolean
  settlement?: SaleSettlementInput
}

export function issueInvoiceCredit(input: InvoiceCreditInput, replacement?: InvoiceReplacementInput, now = new Date()) {
  const parsed = invoiceCreditSchema.parse(input)
  if ((parsed.kind === 'replace') !== Boolean(replacement)) throw new Error('Confirm the replacement in Checkout.')
  return withStockTransaction(async (req) => {
    const { payload } = req
    const { docs: [existing] } = await payload.find({
      collection: 'invoice-credit-notes', req, depth: 0, limit: 1, where: { requestId: { equals: parsed.requestId } },
    })
    if (existing) {
      if (moneyRelationId(existing.invoice) !== parsed.invoiceId || existing.kind !== parsed.kind) {
        throw new Error('This credit request is already linked to another invoice.')
      }
      return existing
    }
    const original = await readInvoice(parsed.invoiceId, req)
    const market = getDocumentMarket(original)
    if (original.issuedAt > now.toISOString()) throw new Error('A credit note cannot predate its invoice.')
    const notes = await findCreditsForInvoices(payload, [original.id], req)
    const previous = notes.filter(({ invoice }) => moneyRelationId(invoice) === original.id)
    const [tender, values] = await Promise.all([getCreditTender(original, notes, req), valuation(original, req)])
    if (!tender.verified) throw new Error('Confirm the original payment before issuing a credit note for this invoice.')
    const items = calculateCreditItems(original, previous, parsed, values.costs, values.commissions, values.stockCosts)
    const totals = items.reduce((sum, item) => ({
      netMinor: sum.netMinor + item.netMinor, vatMinor: sum.vatMinor + item.vatMinor, totalMinor: sum.totalMinor + item.totalMinor,
    }), { netMinor: 0, vatMinor: 0, totalMinor: 0 })
    if ((parsed.expectedCreditMinor !== undefined && parsed.expectedCreditMinor !== totals.totalMinor) ||
        (parsed.expectedPaidMinor !== undefined && parsed.expectedPaidMinor !== tender.paidAvailable)) {
      throw new Error('The invoice balance changed. Refresh and review the credit again.')
    }
    if (!totals.totalMinor) throw new Error('The credit note must have a positive amount.')

    const issuedAt = now.toISOString()
    const id = parsed.requestId
    const restored: string[] = []
    for (const item of items) {
      if (!item.restockedPieces) continue
      const productId = moneyRelationId(item.product)
      if (!productId) throw new Error('The original stock product could not be found.')
      const product = await payload.findByID({ collection: 'products', req, id: productId, depth: 0 })
      const movement = await prepareStockMovement(req, product, item.restockedPieces, issuedAt, {
        kind: 'return', person: moneyRelationId(original.customerPerson), personName: original.customerSnapshotName || original.buyer?.name,
      }, item.stockCostMinor)
      const saved = await saveStockMovement(req, { ...movement, invoice: original.id })
      restored.push(saved.id)
    }

    const allocation = allocateCreditTender(tender, totals)
    const corrected = replacement && await finalizeReplacement(req, original, replacement, tender, allocation.paidCredit, now)
    const carriedMinor = corrected ? corrected.carriedMinor : 0
    const { funding, reserveVatDelta, refundVatMinor, carriedVatMinor } = settleCreditFunding(
      allocation, carriedMinor, corrected ? corrected.carriedTaxForReplacement : 0,
      corrected && tender.vatExcluded ? corrected.invoice.vatMinor : 0,
    )
    const refundDueMinor = allocation.paidCredit - carriedMinor
    const note = await payload.create({
      collection: 'invoice-credit-notes', req, depth: 0,
      data: {
        id, requestId: parsed.requestId, invoice: original.id, replacement: corrected ? corrected.invoice.id : undefined,
        kind: parsed.kind, reason: parsed.reason, items, issuedAt, number: await getNumber(req, now), ...totals,
        collectionMinor: allocation.collectionMinor, carriedMinor, carriedVatMinor, refundDueMinor, refundVatMinor, funding,
        qrPayload: original.invoiceType === 'simplified' ? encodeZatcaQr({
          sellerName: original.seller.nameArabic || original.seller.nameEnglish, vatNumber: original.seller.vatNumber!,
          timestamp: toSaudiISOString(now), total: minorToDecimal(totals.totalMinor, market),
          vatTotal: minorToDecimal(totals.vatMinor, market),
        }) : undefined,
      },
    })
    for (const movement of restored) {
      await payload.update({ collection: 'stock-movements', id: movement, data: { creditNote: note.id }, depth: 0, req })
    }
    await postVatAllocation(req, note, issuedAt, `creditVat:${note.id}`, reserveVatDelta)
    if (parsed.refundAccount && refundDueMinor) {
      await writeRefund(req, note, { requestId: parsed.requestId, amountMinor: refundDueMinor, account: parsed.refundAccount }, now)
    }
    return note
  })
}

async function finalizeReplacement(
  req: StockRequest, original: Invoice, input: InvoiceReplacementInput,
  tender: Awaited<ReturnType<typeof getCreditTender>>, paidCredit: number, now: Date,
) {
  if (await findByIdempotencyKey(input.invoice.idempotencyKey, req)) throw new Error('This replacement request has already been used.')
  const customerPersonId = input.settlement?.personId || input.invoice.customerPersonId
  const bankPending = !input.settlement && input.cashAccount === 'bank' && input.bankPending
  const invoice = await finalizeInvoice({ ...input.invoice, customerPersonId }, {
    unpaid: !bankPending, bankPending, cashAccount: bankPending ? 'bank' : undefined, issuedAt: now, salesChannel: original.salesChannel,
    serviceBoardDetails: original.serviceBoardDetails ? {
      customerName: original.serviceBoardDetails.customerName ?? undefined,
      customerPhone: original.serviceBoardDetails.customerPhone ?? undefined,
      note: original.serviceBoardDetails.note ?? undefined,
    } : undefined,
  }, req)
  const collectible = invoiceCollectionAmount(invoice, tender.vatExcluded)
  const carriedMinor = Math.min(collectible, paidCredit)
  const remainder = collectible - carriedMinor
  const totalVat = tender.vatExcluded ? 0 : invoice.vatMinor
  const carriedTaxForReplacement = proratedMinor(totalVat, carriedMinor, collectible)
  if (input.settlement) {
    if (!remainder || (input.settlement.initialPayment?.amountMinor ?? 0) >= remainder) {
      throw new Error('The new payment must be less than the balance after carryover.')
    }
    const account = await createMoneyAccount({
      direction: 'owedToUs', kind: 'unpaidInvoice', personId: input.settlement.personId, invoiceId: invoice.id,
      idempotencyKey: input.settlement.accountIdempotencyKey, excludeInvoiceVat: tender.vatExcluded,
      recordDate: todayDateInput(getDocumentMarket(invoice), now),
    }, req)
    if (input.settlement.initialPayment) {
      const payment = input.settlement.initialPayment
      const vat = proratedMinor(totalVat, carriedMinor + payment.amountMinor, collectible) - carriedTaxForReplacement
      await createMoneyPaymentInTransaction({
        ...payment, accountId: account.id, createReceiptVoucher: false, paymentDate: todayDateInput(getDocumentMarket(invoice), now),
      }, req, vat)
    }
  } else if (remainder && !bankPending) {
    if (!input.cashAccount) throw new Error('Choose Cash or Bank, or track the remaining amount as unpaid.')
    await postInvoiceReceipt(req, invoice, input.cashAccount, now.toISOString(), remainder, totalVat - carriedTaxForReplacement)
  }
  return { invoice, carriedMinor, carriedTaxForReplacement }
}

export async function getCreditDocument(id: string) {
  const payload = await getPayload({ config })
  const note = await payload.findByID({ collection: 'invoice-credit-notes', id, depth: 0, disableErrors: true })
  if (!note) return null
  const originalId = moneyRelationId(note.invoice)!
  const replacementId = moneyRelationId(note.replacement)
  const [original, replacement, refunds] = await Promise.all([
    readInvoice(originalId, { payload }),
    replacementId ? readInvoice(replacementId, { payload }) : null,
    getRefundsForNotes(payload, [note.id]),
  ])
  return { note, original, replacement, refunds }
}

export async function getOutstandingRefunds() {
  const payload = await getPayload({ config })
  const { docs: notes } = await payload.find({
    collection: 'invoice-credit-notes', depth: 1, pagination: false, sort: ['-issuedAt', '-id'],
    where: { refundDueMinor: { greater_than: 0 } },
  })
  const refunds = await getRefundsForNotes(payload, notes.map(({ id }) => id))
  const paid = new Map<string, number>()
  for (const refund of refunds) {
    const id = moneyRelationId(refund.note)!
    paid.set(id, (paid.get(id) ?? 0) + refund.amountMinor)
  }
  return notes.flatMap((note) => {
    const remaining = note.refundDueMinor - (paid.get(note.id) ?? 0)
    if (!remaining || typeof note.invoice === 'string') return []
    return [{ id: note.id, number: note.number, issuedAt: note.issuedAt, invoiceId: note.invoice.id,
      invoiceNumber: note.invoice.invoiceNumber, remaining,
      customer: note.invoice.customerSnapshotName || note.invoice.buyer?.name || note.invoice.serviceBoardDetails?.customerName }]
  })
}

export async function getCreditHistory(page: number, search: string) {
  const payload = await getPayload({ config })
  return payload.find({ collection: 'invoice-credit-notes', depth: 1, page, limit: 30,
    sort: ['-issuedAt', '-id'], where: search ? { number: { like: search } } : undefined,
    populate: { invoices: { invoiceNumber: true } },
  })
}
