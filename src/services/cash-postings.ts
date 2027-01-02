import type { CollectionAfterChangeHook, Payload, PayloadRequest } from 'payload'

import { paymentFunding } from '@/lib/payment-funding'
import { proratedMinor } from '@/lib/invoice-credit'
import { moneyRelationId } from '@/lib/money-accounts'
import { toMarketDateInput } from '@/lib/calendar'
import { cashAccountForPayment, cashDeltas, type CashAccount } from '@/lib/cash'
import { getDocumentMarket, type MarketProfile } from '@/lib/market'
import type { CashLedger, EmployeePayrollEntry, Expense, Invoice, MoneyAccount, MoneyPayment, StockPurchase } from '@/payload-types'

import { findCreditsForInvoices } from './invoice-credit-balances'
import { invoiceReceiptSource } from './invoice-receipt-postings'
import { getCreditTender } from './invoice-credit-tenders'

export type CashRequest = Pick<PayloadRequest, 'payload' | 'transactionID'>

export async function getCashOpening(payload: Payload, req?: CashRequest) {
  return payload.findByID({ collection: 'cash-ledger', id: 'opening', depth: 0, disableErrors: true, req })
}

export function cashPaymentTime(
  paymentDate: string,
  market: MarketProfile,
  now: Date,
  previousDate?: string,
) {
  const day = toMarketDateInput(paymentDate, market)
  const today = toMarketDateInput(now.toISOString(), market)
  if (previousDate && toMarketDateInput(previousDate, market) === day) return previousDate
  return day === today ? now.toISOString() : paymentDate
}

type Posting =
  Pick<CashLedger, 'effectiveAt' | 'kind' | 'note' | 'countryCode' | 'currencyCode' | 'cashMinor' | 'bankMinor' | 'cashVatMinor' | 'bankVatMinor' | 'outsideMinor'>

async function getActiveCashPosting(req: CashRequest, source: string) {
  const { docs } = await req.payload.find({
    collection: 'cash-ledger', depth: 0, limit: 1, req, where: { activeSource: { equals: source } },
  })
  return docs[0]
}

function requireTransaction(req: CashRequest) {
  if (req.transactionID == null) {
    throw new Error('Cash tracking requires a database transaction.')
  }
}

async function replaceCashPosting(req: CashRequest, source: string, previous: CashLedger | undefined, next?: Posting, activeSource = source) {
  if (!previous && !next) return
  if (
    previous && next && previous.effectiveAt === next.effectiveAt &&
    previous.cashMinor === next.cashMinor && previous.bankMinor === next.bankMinor &&
    (previous.outsideMinor ?? 0) === (next.outsideMinor ?? 0) &&
    previous.cashVatMinor === next.cashVatMinor && previous.bankVatMinor === next.bankVatMinor
  ) return

  requireTransaction(req)
  if (previous) {
    await req.payload.update({
      collection: 'cash-ledger', id: previous.id, data: { activeSource: null }, req, depth: 0,
    })
    await req.payload.create({
      collection: 'cash-ledger', req, depth: 0,
      data: {
        outsideMinor: previous.outsideMinor == null ? undefined : -previous.outsideMinor,
        cashMinor: -previous.cashMinor,
        bankMinor: -previous.bankMinor,
        kind: 'correction',
        cashVatMinor: previous.cashVatMinor == null ? undefined : -previous.cashVatMinor,
        bankVatMinor: previous.bankVatMinor == null ? undefined : -previous.bankVatMinor,
        note: previous.note,
        effectiveAt: previous.effectiveAt,
        countryCode: previous.countryCode,
        currencyCode: previous.currencyCode,
        source,
        shiftOverride: previous.shiftOverride,
      },
    })
  }
  if (next) {
    const shiftOverride = previous?.effectiveAt === next.effectiveAt ? previous.shiftOverride : undefined
    await req.payload.create({ collection: 'cash-ledger', data: { ...next, source, activeSource, shiftOverride }, req, depth: 0 })
  }
}

type AutomaticPosting = {
  account?: CashAccount
  registerMinor?: number | null
  outgoing?: boolean
  amount: number
  date: string
  market: MarketProfile
  note: string
  exactTime?: boolean
  vatMinor?: number
}

async function syncCashPosting(
  req: CashRequest,
  kind: 'sale' | 'payment' | 'expense' | 'payroll' | 'stockPurchase' | 'moneyAdvance',
  sourceId: string,
  input: AutomaticPosting,
) {
  const source = `${kind}:${sourceId}`
  const current = await getActiveCashPosting(req, source)
  const { market, account } = input
  const effectiveAt = input.exactTime ? input.date
    : cashPaymentTime(input.date, market, new Date(), current?.effectiveAt)
  const funding = input.outgoing ? paymentFunding(-input.amount, account, input.registerMinor) : undefined
  const next = (account || funding) && input.amount ? {
    ...(funding ? { cashMinor: -funding.register, bankMinor: -funding.bank, outsideMinor: -funding.outside }
      : cashDeltas(account!, input.amount)),
    ...(input.vatMinor != null && { cashVatMinor: account === 'cash' ? input.vatMinor : 0, bankVatMinor: account === 'bank' ? input.vatMinor : 0 }),
    kind: kind === 'moneyAdvance' ? (input.amount > 0 ? 'income' as const : 'outflow' as const)
      : kind === 'stockPurchase' ? 'outflow' as const : kind,
    note: input.note.slice(0, 500),
    effectiveAt,
    countryCode: market.countryCode,
    currencyCode: market.currencyCode,
  } : undefined
  const apply = () => replaceCashPosting(req, source, current, next)
  if (!current || !['stockPurchase', 'expense', 'payment', 'payroll'].includes(kind) ||
      (kind === 'payment' && input.amount > 0)) return apply()

  // An edited payment can affect two days. Keep the counted amounts and adjust
  // the expected balances and reconciliation for both original and new dates.
  const { reconcileClosingAfterReceiptChange } = await import('./cash-closing')
  const date = current.effectiveAt
  const moved = next && toMarketDateInput(date, market) !== toMarketDateInput(effectiveAt, market)
  await reconcileClosingAfterReceiptChange(req, market, date, () => moved
    ? reconcileClosingAfterReceiptChange(req, market, effectiveAt, apply)
    : apply())
}

export function postMoneyAdvance(
  req: CashRequest, record: MoneyAccount, sourceId: string, date: string, amountMinor: number, account?: CashAccount,
) {
  return syncCashPosting(req, 'moneyAdvance', sourceId, {
    account,
    date,
    amount: record.direction === 'owedToUs' ? -amountMinor : amountMinor,
    market: getDocumentMarket(record),
    note: `${record.personSnapshot.name} · ${record.recordNumber}`,
  })
}

export function postInvoiceReceipt(
  req: CashRequest, invoice: Invoice, account: CashAccount, effectiveAt: string, amount = invoice.totalMinor, vatMinor?: number,
) {
  return syncCashPosting(req, 'sale', invoice.id, {
    account, amount, date: effectiveAt, exactTime: true, vatMinor,
    market: getDocumentMarket(invoice), note: invoice.invoiceNumber,
  })
}

export async function postBankDeposit(req: CashRequest, invoice: Invoice, id: string, effectiveAt: string, amountMinor: number, vatMinor: number) {
  requireTransaction(req)
  await req.payload.create({
    collection: 'cash-ledger', req, depth: 0,
    data: {
      id, source: invoiceReceiptSource(invoice.id), activeSource: id, kind: 'sale',
      ...cashDeltas('bank', amountMinor), cashVatMinor: 0, bankVatMinor: vatMinor,
      ...cashInvoicePostingDetails(invoice, effectiveAt),
    },
  })
}

function cashInvoicePostingDetails(invoice: Invoice, effectiveAt: string) {
  const { countryCode, currencyCode } = getDocumentMarket(invoice)
  return { effectiveAt, countryCode, currencyCode, note: invoice.invoiceNumber }
}

export function moveInvoiceReceipt(req: CashRequest, posting: CashLedger, account: CashAccount) {
  if (!posting.source || !posting.activeSource) throw new Error('This receipt is no longer active.')
  const vat = posting.cashVatMinor == null && posting.bankVatMinor == null
    ? undefined : (posting.cashVatMinor ?? 0) + (posting.bankVatMinor ?? 0)
  return replaceCashPosting(req, posting.source, posting, {
    kind: 'sale', effectiveAt: posting.effectiveAt, note: posting.note,
    countryCode: posting.countryCode, currencyCode: posting.currencyCode,
    ...cashDeltas(account, posting.cashMinor + posting.bankMinor),
    cashVatMinor: vat == null ? undefined : account === 'cash' ? vat : 0,
    bankVatMinor: vat == null ? undefined : account === 'bank' ? vat : 0,
  }, posting.activeSource)
}

export async function rescheduleInvoiceReceipt(req: CashRequest, invoice: Invoice, effectiveAt: string) {
  const source = invoiceReceiptSource(invoice.id)
  const receipt = await getActiveCashPosting(req, source)
  if (!receipt) return
  const { cashMinor, bankMinor, cashVatMinor, bankVatMinor } = receipt
  await replaceCashPosting(req, source, receipt, {
    kind: 'sale', ...cashInvoicePostingDetails(invoice, effectiveAt),
    cashMinor, bankMinor, cashVatMinor, bankVatMinor,
  })
}

export function postDirectStockPayment(req: CashRequest, purchase: StockPurchase, account: CashAccount) {
  return syncCashPosting(req, 'stockPurchase', purchase.id, {
    outgoing: !purchase.excludeFromCash, registerMinor: purchase.registerMinor,
    account: purchase.excludeFromCash ? undefined : account, amount: -purchase.totalMinor, date: purchase.postedAt, exactTime: true,
    market: getDocumentMarket(purchase), note: purchase.number,
  })
}

export const postCashInvoice: CollectionAfterChangeHook<Invoice> = async ({ doc, operation, req, context }) => {
  if (operation !== 'create' || doc.totalMinor === 0 || context.cashInvoiceUnpaid === true) return doc
  if (doc.entrySource === 'paperBackfill') {
    if (doc.cashAccount) {
      const effectiveAt = cashPaymentTime(doc.issuedAt, getDocumentMarket(doc), new Date(doc.createdAt))
      await postInvoiceReceipt(req, doc, doc.cashAccount, effectiveAt)
    }
    return doc
  }
  if (!doc.cashAccount) {
    if (await getCashOpening(req.payload, req)) throw new Error('Select Cash or Bank to record this sale.')
    return doc
  }
  if (!doc.bankPending) await postInvoiceReceipt(req, doc, doc.cashAccount, doc.createdAt)
  return doc
}

export const syncCashInvoiceTracking: CollectionAfterChangeHook<MoneyAccount> = async ({ doc, previousDoc, operation, req }) => {
  const invoiceId = typeof doc.invoice === 'string' ? doc.invoice : doc.invoice?.id
  if (!invoiceId || (operation === 'update' && doc.status === previousDoc.status)) return doc
  const source = `sale:${invoiceId}`
  const current = await getActiveCashPosting(req, source)
  if (doc.status === 'confirmed') {
    // A live sale can be moved to Money to Receive after the invoice was saved.
    // Remove its original paid amount so collecting it later books only once.
    await replaceCashPosting(req, source, current)
  } else if (!current) {
    const { docs: [sale] } = await req.payload.find({
      collection: 'cash-ledger', depth: 0, limit: 1, req,
      sort: '-createdAt',
      where: { source: { equals: source }, kind: { equals: 'sale' } },
    })
    if (sale) {
      const invoice = await req.payload.findByID({ collection: 'invoices', id: invoiceId, depth: 0, req })
      const market = getDocumentMarket(invoice)
      const effectiveAt = invoice.entrySource === 'paperBackfill'
        ? cashPaymentTime(invoice.issuedAt, market, new Date(), sale.effectiveAt)
        : sale.effectiveAt
      await replaceCashPosting(req, source, undefined, {
        kind: 'sale',
        effectiveAt, cashMinor: sale.cashMinor, bankMinor: sale.bankMinor,
        cashVatMinor: sale.cashVatMinor, bankVatMinor: sale.bankVatMinor,
        countryCode: sale.countryCode, currencyCode: sale.currencyCode, note: sale.note,
      })
    }
  }
  return doc
}

export const postCashPayment: CollectionAfterChangeHook<MoneyPayment> = async ({ doc, previousDoc, operation, req, context }) => {
  if (context.refreshingProfit) return doc
  const amountChanged = operation === 'update' && previousDoc.amountMinor !== doc.amountMinor
  const fundingChanged = operation === 'update' && previousDoc.registerMinor !== doc.registerMinor
  if (doc.status === 'voided' || amountChanged || doc.excludeFromCash || fundingChanged) {
    const expense = await req.payload.count({
      collection: 'expenses', req, where: { cashPayment: { equals: doc.id } },
    })
    if (expense.totalDocs) throw new Error('Unlink this payment from its expense before changing the amount or voiding it.')
  }

  let vatMinor = typeof context.invoiceReceiptVatMinor === 'number' ? context.invoiceReceiptVatMinor : undefined
  if (vatMinor === undefined && doc.status === 'confirmed' && doc.direction === 'owedToUs' && cashAccountForPayment(doc.paymentMethod)) {
    const accountId = moneyRelationId(doc.account)
    const account = accountId && await req.payload.findByID({ collection: 'money-accounts', req, depth: 0, id: accountId })
    const invoiceId = account ? moneyRelationId(account.invoice) : undefined
    if (invoiceId) {
      const notes = await findCreditsForInvoices(req.payload, [invoiceId], req)
      if (notes.length) {
        const invoice = await req.payload.findByID({ collection: 'invoices', id: invoiceId, depth: 0, req })
        const tender = await getCreditTender(invoice, notes, req)
        const applied = tender.payments.find(({ id }) => id === doc.id)?.amountMinor ?? 0
        vatMinor = proratedMinor(tender.vat, tender.paidAvailable, tender.collectible) -
          proratedMinor(tender.vat, tender.paidAvailable - applied, tender.collectible)
      }
    }
  }
  await syncCashPosting(req, 'payment', doc.id, {
    vatMinor,
    outgoing: doc.direction === 'weOwe' && doc.status === 'confirmed' && !doc.excludeFromCash,
    registerMinor: doc.registerMinor,
    account: doc.status === 'confirmed' && !doc.excludeFromCash ? cashAccountForPayment(doc.paymentMethod) : undefined,
    amount: doc.direction === 'owedToUs' ? doc.amountMinor : -doc.amountMinor,
    date: doc.paymentDate, market: getDocumentMarket(doc), note: doc.personSnapshot.name,
  })
  return doc
}

export const postCashExpense: CollectionAfterChangeHook<Expense> = async ({ doc, req }) => {
  const link = typeof doc.cashPayment === 'string' ? doc.cashPayment : doc.cashPayment?.id
  if (link) {
    if (doc.status !== 'confirmed' || doc.paymentStatus !== 'paid') {
      throw new Error('Only a paid expense can be linked to a Money payment.')
    }
    const payment = await req.payload.findByID({ collection: 'money-payments', id: link, req, depth: 1 })
    const { getDocumentPaymentAmounts } = await import('./money-document-payments')
    const { stock } = await getDocumentPaymentAmounts(req.payload, typeof payment.account === 'string' ? [] : [payment.account], req)
    if (stock.some(({ paymentId }) => paymentId === link)) {
      throw new Error('Stock purchases cannot be counted as operating expenses.')
    }
    const source = await getActiveCashPosting(req, `payment:${link}`)
    const account = cashAccountForPayment(doc.paymentMethod)
    const expected = paymentFunding(doc.totalMinor, doc.paymentMethod, doc.registerMinor)
    if (!source || payment.direction !== 'weOwe' || payment.status !== 'confirmed' ||
        account !== cashAccountForPayment(payment.paymentMethod) || source.cashMinor !== -expected.register ||
        source.bankMinor !== -expected.bank || (source.outsideMinor ?? 0) !== -expected.outside ||
        source.countryCode !== doc.countryCode ||
        toMarketDateInput(source.effectiveAt, getDocumentMarket(doc)) !==
        toMarketDateInput(doc.paidAt || doc.billDate, getDocumentMarket(doc))) {
      throw new Error('Choose a Money payment with the same date, amount, and payment method.')
    }
  }
  await syncCashPosting(req, 'expense', doc.id, {
    outgoing: !link && !doc.excludeFromCash && doc.status === 'confirmed' && doc.paymentStatus === 'paid',
    registerMinor: doc.registerMinor,
    account: !link && !doc.excludeFromCash && doc.status === 'confirmed' && doc.paymentStatus === 'paid'
      ? cashAccountForPayment(doc.paymentMethod) : undefined,
    amount: -doc.totalMinor,
    date: doc.paidAt || doc.billDate,
    market: getDocumentMarket(doc),
    note: doc.name,
  })
  return doc
}

export const postCashPayroll: CollectionAfterChangeHook<EmployeePayrollEntry> = async ({ doc, req }) => {
  if (doc.entryType !== 'payout') return doc
  await syncCashPosting(req, 'payroll', doc.id, {
    outgoing: true, account: cashAccountForPayment(doc.paymentMethod), amount: -doc.amountMinor,
    date: doc.entryDate, market: getDocumentMarket(doc), note: doc.employeeSnapshot.name,
  })
  return doc
}
