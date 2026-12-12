import config from '@payload-config'
import { getPayload, type Payload, type Where } from 'payload'

import { proratedMinor, readCreditFunding } from '@/lib/invoice-credit'
import { moneyRelationId } from '@/lib/money-accounts'
import { getCreditTender } from './invoice-credit-tenders'
import { ensureCreditPaymentEditable, findCreditsForInvoices } from './invoice-credit-balances'
import { dateInputToISOString, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { salePaymentCorrectionSchema, type CashAccount, type SalePaymentCorrectionInput } from '@/lib/cash'
import { getDocumentMarket, type MarketProfile } from '@/lib/market'
import type { CashLedger } from '@/payload-types'

import { reconcileClosingAfterReceiptChange } from './cash-closing'
import { cashPaymentTime, postInvoiceReceipt, type CashRequest } from './cash-postings'
import { cashTransaction } from './cash-report'
import { marketContextFromSettings } from './settings'

const sourceFor = (id: string) => `sale:${id}`

async function findSalePosting(payload: Payload, invoiceId: string, req?: CashRequest) {
  const { docs: [posting] } = await payload.find({
    collection: 'cash-ledger', limit: 1, depth: 0, req,
    where: { activeSource: { equals: sourceFor(invoiceId) } },
  })
  return posting
}

function saleReceipt(posting?: CashLedger) {
  if (posting?.kind !== 'sale') return null
  const { id, cashMinor, bankMinor, effectiveAt } = posting
  if (cashMinor > 0 && bankMinor === 0) return { id, account: 'cash' as const, amountMinor: cashMinor, effectiveAt }
  if (bankMinor > 0 && cashMinor === 0) return { id, account: 'bank' as const, amountMinor: bankMinor, effectiveAt }
  return null
}

export type InvoiceSaleReceipt = NonNullable<ReturnType<typeof saleReceipt>>

export async function getInvoiceSaleReceipt(invoiceId: string) {
  return saleReceipt(await findSalePosting(await getPayload({ config }), invoiceId))
}

export async function correctSalePaymentMethod(input: SalePaymentCorrectionInput) {
  const { invoiceId, receiptId, account } = salePaymentCorrectionSchema.parse(input)
  return cashTransaction(async (req) => {
    const receipt = saleReceipt(await findSalePosting(req.payload, invoiceId, req))
    if (!receipt) throw new Error('This invoice has no recorded Cash or Bank receipt to correct.')
    if (receipt.account === account) return
    if (receipt.id !== receiptId) throw new Error('This payment has changed. Refresh the invoice and try again.')

    const invoice = await req.payload.findByID({ collection: 'invoices', id: invoiceId, req, depth: 0 })
    await ensureCreditPaymentEditable(invoiceId, req)
    await reconcileClosingAfterReceiptChange(req, getDocumentMarket(invoice), receipt.effectiveAt, () =>
      postInvoiceReceipt(req, invoice, account, receipt.effectiveAt, receipt.amountMinor))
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
  const excluded = new Set<string>()
  const credits = new Map<string, { collection: number; latest?: string }>()
  for (let offset = 0; offset < docs.length; offset += 150) {
    const invoiceIds = docs.slice(offset, offset + 150).map(({ id }) => id)
    const [{ docs: due }, { docs: received }, notes] = await Promise.all([
      payload.find({
        collection: 'money-accounts', req, depth: 0, pagination: false, select: { invoice: true },
        where: { invoice: { in: invoiceIds }, status: { equals: 'confirmed' } },
      }),
      payload.find({
        collection: 'cash-ledger', req, depth: 0, pagination: false, select: { activeSource: true },
        where: { activeSource: { in: invoiceIds.map(sourceFor) } },
      }),
      findCreditsForInvoices(payload, invoiceIds, req),
    ])
    for (const note of notes) {
      const originalId = moneyRelationId(note.invoice)!
      const state = credits.get(originalId) ?? { collection: 0 }
      state.collection += note.collectionMinor
      state.latest = note.issuedAt
      credits.set(originalId, state)
      const replacementId = moneyRelationId(note.replacement)
      if (replacementId) {
        const replacement = credits.get(replacementId) ?? { collection: 0 }
        replacement.collection += note.carriedMinor + readCreditFunding(note).replacementExcludedVatMinor
        replacement.latest = note.issuedAt
        credits.set(replacementId, replacement)
      }
    }
    for (const row of due) if (typeof row.invoice === 'string') excluded.add(row.invoice)
    for (const row of received) if (row.activeSource) excluded.add(row.activeSource.slice('sale:'.length))
  }
  return docs.flatMap((invoice) => {
    const credit = credits.get(invoice.id)
    const totalMinor = invoice.totalMinor - (credit?.collection ?? 0)
    if (excluded.has(invoice.id) || totalMinor <= 0 || (credit && !invoice.bankPending)) return []
    return [{ ...invoice, totalMinor, earliestReceiptAt: credit?.latest ?? invoice.issuedAt }]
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
        const posting = await findSalePosting(req.payload, id, req)
        if (posting && (account === 'cash' ? posting.cashMinor > 0 : posting.bankMinor > 0)) continue
        throw new Error('A selected sale has changed. Refresh the list and try again.')
      }
      const invoice = await req.payload.findByID({ collection: 'invoices', id, req, depth: 0 })
      await reconcileClosingAfterReceiptChange(req, market, invoice.issuedAt, () =>
        postInvoiceReceipt(req, invoice, account, invoice.issuedAt))
    }
  })
}

export async function confirmBankReceipt(invoiceId: string, date: string, amountMinor: number) {
  return cashTransaction(async (req) => {
    const market = marketContextFromSettings(await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })).profile
    const now = new Date()
    const [row] = await reviewableSales(req.payload, market, now, req, [invoiceId])
    if (!row?.bankPending) {
      const posting = await findSalePosting(req.payload, invoiceId, req)
      if (posting?.bankMinor === amountMinor && toMarketDateInput(posting.effectiveAt, market) === date) return
      throw new Error('This sale is no longer waiting for a bank receipt.')
    }
    if (date < toMarketDateInput(row.earliestReceiptAt, market) || date > todayDateInput(market, now) ||
        !Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > row.totalMinor) {
      throw new Error('Enter a receipt date on or after the sale and an amount up to the sale total.')
    }
    const invoice = await req.payload.findByID({ collection: 'invoices', id: invoiceId, depth: 0, req })
    const notes = await findCreditsForInvoices(req.payload, [invoiceId], req)
    const tender = notes.length ? await getCreditTender(invoice, notes, req) : null
    const tax = tender ? proratedMinor(tender.vat, tender.paidAvailable + amountMinor, tender.collectible) -
      proratedMinor(tender.vat, tender.paidAvailable, tender.collectible) : undefined
    const paymentAt = cashPaymentTime(dateInputToISOString(date, market), market, now)
    await postInvoiceReceipt(req, invoice, 'bank', paymentAt < row.earliestReceiptAt ? row.earliestReceiptAt : paymentAt, amountMinor, tax)
  })
}
