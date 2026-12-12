import config from '@payload-config'
import { getPayload, type Payload, type Where } from 'payload'

import { proratedMinor } from '@/lib/invoice-credit'
import { moneyRelationId } from '@/lib/money-accounts'
import { getCreditTender } from './invoice-credit-tenders'
import { creditBalances, ensureCreditPaymentEditable, findCreditsForInvoices, invoiceCreditBalance } from './invoice-credit-balances'
import { dateInputToISOString, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { salePaymentCorrectionSchema, type CashAccount, type SalePaymentCorrectionInput } from '@/lib/cash'
import { getDocumentMarket, type MarketProfile } from '@/lib/market'
import type { CashLedger } from '@/payload-types'

import { reconcileClosingAfterReceiptChange } from './cash-closing'
import { cashPaymentTime, moveInvoiceReceipt, postBankDeposit, postInvoiceReceipt, type CashRequest } from './cash-postings'
import { cashTransaction } from './cash-report'
import { findInvoiceReceiptPostings, totalInvoiceReceipts } from './invoice-receipt-postings'
import { marketContextFromSettings } from './settings'

function saleReceipt(posting?: CashLedger) {
  if (posting?.kind !== 'sale') return null
  const { id, cashMinor, bankMinor, effectiveAt } = posting
  if (cashMinor > 0 && bankMinor === 0) return { id, account: 'cash' as const, amountMinor: cashMinor, effectiveAt }
  if (bankMinor > 0 && cashMinor === 0) return { id, account: 'bank' as const, amountMinor: bankMinor, effectiveAt }
  return null
}

export type InvoiceSaleReceipt = NonNullable<ReturnType<typeof saleReceipt>>

export async function getInvoiceReceiptSummary(invoiceId: string) {
  const postings = (await findInvoiceReceiptPostings(await getPayload({ config }), [invoiceId])).get(invoiceId) ?? []
  return { totals: totalInvoiceReceipts(postings), editable: postings.length === 1 ? saleReceipt(postings[0]) : null }
}

export async function getInvoiceSaleReceipt(invoiceId: string) {
  return (await getInvoiceReceiptSummary(invoiceId)).editable
}

export async function correctSalePaymentMethod(input: SalePaymentCorrectionInput) {
  const { invoiceId, receiptId, account } = salePaymentCorrectionSchema.parse(input)
  return cashTransaction(async (req) => {
    const postings = (await findInvoiceReceiptPostings(req.payload, [invoiceId], req)).get(invoiceId) ?? []
    if (postings.length > 1) throw new Error('This invoice has multiple payments. Review the individual receipts in Cash Summary.')
    if (!postings.length) throw new Error('This invoice has no recorded Cash or Bank receipt to correct.')
    const [posting] = postings
    const receipt = saleReceipt(posting)
    if (!receipt) throw new Error('This invoice has no recorded Cash or Bank receipt to correct.')
    if (receipt.account === account) return
    if (receipt.id !== receiptId) throw new Error('This payment has changed. Refresh the invoice and try again.')

    const invoice = await req.payload.findByID({ collection: 'invoices', id: invoiceId, req, depth: 0 })
    await ensureCreditPaymentEditable(invoiceId, req)
    await reconcileClosingAfterReceiptChange(req, getDocumentMarket(invoice), receipt.effectiveAt, () =>
      moveInvoiceReceipt(req, posting, account))
  })
}

async function reviewableSales(payload: Payload, market: MarketProfile, now: Date, req?: CashRequest, ids?: string[]) {
  const today = todayDateInput(market, now)
  const currentDay = dateInputToISOString(today, market)
  const where: Where = {
    countryCode: { equals: market.countryCode },
    issuedAt: { less_than_equal: now.toISOString() },
    totalMinor: { greater_than: 0 },
    or: [
      { ...(!ids && { issuedAt: { greater_than_equal: currentDay } }), cashAccount: { exists: false }, entrySource: { not_equals: 'paperBackfill' } },
      { cashAccount: { equals: 'bank' }, bankPending: { equals: true } },
    ],
  }
  if (ids) where.id = { in: ids }
  const { docs } = await payload.find({
    collection: 'invoices', depth: 0, pagination: false, req, sort: ['-issuedAt', 'id'],
    select: { invoiceNumber: true, totalMinor: true, issuedAt: true, bankPending: true },
    where,
  })
  const invoiceIds = docs.map(({ id }) => id)
  const excluded = new Set<string>()
  const [received, notes] = await Promise.all([
    findInvoiceReceiptPostings(payload, invoiceIds, req),
    findCreditsForInvoices(payload, invoiceIds, req),
  ])
  for (let offset = 0; offset < invoiceIds.length; offset += 150) {
    const { docs: due } = await payload.find({
      collection: 'money-accounts', req, depth: 0, pagination: false, select: { invoice: true },
      where: { invoice: { in: invoiceIds.slice(offset, offset + 150) }, status: { equals: 'confirmed' } },
    })
    for (const row of due) {
      const id = moneyRelationId(row.invoice)
      if (id) excluded.add(id)
    }
  }
  const balances = creditBalances(notes)
  const latestCredit = new Map<string, string>()
  for (const note of notes) {
    for (const id of [moneyRelationId(note.invoice), moneyRelationId(note.replacement)]) {
      if (id && note.issuedAt > (latestCredit.get(id) ?? '')) latestCredit.set(id, note.issuedAt)
    }
  }

  return docs.flatMap((invoice) => {
    const postings = received.get(invoice.id) ?? []
    if (excluded.has(invoice.id) || (!invoice.bankPending && (postings.length || balances.has(invoice.id)))) return []
    const { cashMinor, bankMinor } = totalInvoiceReceipts(postings)
    const credit = invoiceCreditBalance(invoice.id, balances)
    const remainingMinor = invoice.totalMinor - credit.excludedVatMinor - credit.reductionMinor
      - credit.carriedMinor + credit.setAsideMinor - cashMinor - bankMinor
    if (remainingMinor <= 0) return []
    const earliestReceiptAt = [invoice.issuedAt, latestCredit.get(invoice.id) ?? '', postings.at(-1)?.effectiveAt ?? ''].sort().at(-1)!
    return [{ ...invoice, totalMinor: remainingMinor, earliestReceiptAt }]
  })
}

export async function getCashSaleReview(market: MarketProfile) {
  const items = await reviewableSales(await getPayload({ config }), market, new Date())
  return {
    legacy: items.filter(({ bankPending }) => !bankPending),
    pending: items.filter(({ bankPending }) => bankPending),
  }
}

export type CashSaleReview = Awaited<ReturnType<typeof getCashSaleReview>>

export async function classifyCashSales(invoiceIds: string[], account: CashAccount) {
  return cashTransaction(async (req) => {
    const market = marketContextFromSettings(await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })).profile
    const rows = await reviewableSales(req.payload, market, new Date(), req, invoiceIds)
    const eligible = new Set(rows.filter(({ bankPending }) => !bankPending).map(({ id }) => id))
    for (const id of new Set(invoiceIds)) {
      if (!eligible.has(id)) {
        const postings = (await findInvoiceReceiptPostings(req.payload, [id], req)).get(id) ?? []
        const totals = totalInvoiceReceipts(postings)
        if (account === 'cash' ? totals.cashMinor > 0 : totals.bankMinor > 0) continue
        throw new Error('A selected sale has changed. Refresh the list and try again.')
      }
      const invoice = await req.payload.findByID({ collection: 'invoices', id, req, depth: 0 })
      await reconcileClosingAfterReceiptChange(req, market, invoice.issuedAt, () =>
        postInvoiceReceipt(req, invoice, account, invoice.issuedAt))
    }
  })
}

export async function confirmBankReceipt(invoiceId: string, date: string, amountMinor: number, requestId?: string) {
  return cashTransaction(async (req) => {
    const id = `bank-deposit:${invoiceId}:${requestId ?? `${date}:${amountMinor}`}`
    const market = marketContextFromSettings(await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })).profile
    const duplicate = await req.payload.findByID({ collection: 'cash-ledger', id, depth: 0, req, disableErrors: true })
    if (duplicate) {
      if (duplicate.bankMinor !== amountMinor || toMarketDateInput(duplicate.effectiveAt, market) !== date) {
        throw new Error('This deposit has already been recorded.')
      }
      return
    }
    const now = new Date()
    const [row] = await reviewableSales(req.payload, market, now, req, [invoiceId])
    if (!row?.bankPending) throw new Error('This sale is no longer waiting for a bank receipt.')
    if (date < toMarketDateInput(row.earliestReceiptAt, market) || date > todayDateInput(market, now) ||
        !Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > row.totalMinor) {
      throw new Error('Enter an amount within the remaining balance and a date on or after the last invoice activity.')
    }
    const invoice = await req.payload.findByID({ collection: 'invoices', id: invoiceId, depth: 0, req })
    const notes = await findCreditsForInvoices(req.payload, [invoiceId], req)
    const tender = await getCreditTender(invoice, notes, req)
    const vat = proratedMinor(tender.vat, tender.paidAvailable + amountMinor, tender.collectible) -
      proratedMinor(tender.vat, tender.paidAvailable, tender.collectible)
    const paymentAt = cashPaymentTime(dateInputToISOString(date, market), market, now)
    // Keep historical deposits ordered within their selected date, including legacy receipts.
    const afterPrevious = new Date(Date.parse(row.earliestReceiptAt) + 1).toISOString()
    const effectiveAt = afterPrevious > paymentAt && afterPrevious <= now.toISOString() &&
      toMarketDateInput(afterPrevious, market) === date
      ? afterPrevious : paymentAt < row.earliestReceiptAt ? row.earliestReceiptAt : paymentAt
    await postBankDeposit(req, invoice, id, effectiveAt, amountMinor, vat)
  })
}
