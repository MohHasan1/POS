import { randomUUID } from 'node:crypto'
import config from '@payload-config'
import { getPayload, type PayloadRequest } from 'payload'
import { z } from 'zod'

import { dateInputToISOString, getPeriodBounds, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { invoicePaymentMethods } from '@/lib/invoice-payment-methods'
import { getDocumentMarket } from '@/lib/market'
import { invoiceCollectionAmount, isLoan, moneyKinds, moneyRelationId as relationshipId, summarizeInvoicePayment, summarizeMoneyAccounts, supportsPayableProducts } from '@/lib/money-accounts'
import { eligibleExpense } from '@/lib/payment-profit'
import { allocateSupplierPayments } from '@/lib/supplier-payments'
import { addedAmount, documentPaymentLimit, documentPayments, maxMoneyMinor, moneyBalance, validateMoneyTimeline } from '@/lib/money-ledger'
import { moneyRecordDetailsSchema, type MoneyRecordDetails } from '@/lib/money-record-details'
import type {
  MoneyAccountInput,
  MoneyAccountUpdateInput,
  MoneyAccountView,
  MoneyDashboard,
  MoneyDirection,
  MoneyInvoiceOption,
  InvoicePaymentSummary,
  MoneyPaymentAmountInput,
  MoneyPaymentInput,
  MoneyPaymentMethod,
  MoneyRecordSummary,
} from '@/lib/money-types'
import type { Invoice, InvoiceCreditNote, InvoiceRefund, MoneyAccount, MoneyAddition, MoneyPayment, MoneyPerson, Product } from '@/payload-types'

import { postMoneyAdvance, type CashRequest } from './cash-postings'
import { cashTransaction } from './cash-report'
import { getRecordAdditions, loadMoneyAdditions } from './money-additions'
import { creditBalances, ensureCreditPaymentEditable, findCreditsForInvoices, findInvoiceCredits, getRefundsForNotes, invoiceCreditBalance } from './invoice-credit-balances'
import { findInvoiceReceiptPostings, totalInvoiceReceipts } from './invoice-receipt-postings'
import { createIssuedReceiptVoucher, voidReceiptVoucher } from './receipt-vouchers'
import { areShopSettingsComplete, getShopSettings, marketContextFromSettings } from './settings'

function optional(value: string | null | undefined) {
  return value?.trim() || undefined
}

export async function activePerson(id: string, req?: Partial<PayloadRequest>): Promise<MoneyPerson> {
  const payload = await getPayload({ config })
  const person = await payload.findByID({ collection: 'money-people', id, req, depth: 0, disableErrors: true })
  if (!person?.active) throw new Error('Choose an active person.')
  return person
}

async function currentMarket(req?: Partial<PayloadRequest>) {
  const settings = await getShopSettings(req)
  if (!areShopSettingsComplete(settings)) {
    throw new Error('Complete business setup before recording money owed.')
  }
  return marketContextFromSettings(settings).profile
}

export async function getMoneyPeople(includeInactive = true): Promise<MoneyPerson[]> {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'money-people',
    pagination: false,
    sort: 'name',
    where: includeInactive ? undefined : { active: { equals: true } },
  })
  return result.docs
}

export async function createMoneyPerson(input: {
  address?: string
  email?: string
  name: string
  note?: string
  phone?: string
}): Promise<MoneyPerson> {
  const payload = await getPayload({ config })
  return payload.create({
    collection: 'money-people',
    data: {
      active: true,
      address: optional(input.address),
      email: optional(input.email),
      name: input.name.trim(),
      note: optional(input.note),
      phone: optional(input.phone),
    },
  })
}

export async function updateMoneyPerson(
  id: string,
  input: {
    active: boolean
    address?: string
    email?: string
    name: string
    note?: string
    phone?: string
  },
): Promise<MoneyPerson> {
  const payload = await getPayload({ config })
  return payload.update({
    collection: 'money-people',
    id,
    data: {
      active: input.active,
      address: optional(input.address) ?? null,
      email: optional(input.email) ?? null,
      name: input.name.trim(),
      note: optional(input.note) ?? null,
      phone: optional(input.phone) ?? null,
    },
  })
}

function allowedKind(direction: MoneyDirection, kind: MoneyAccount['kind']) {
  return moneyKinds[direction].some((option) => option === kind)
}

function productRowsTotal(products: { quantityMilliunits: number; unitPriceMinor?: number | null }[]) {
  const total = products.reduce((sum, { quantityMilliunits, unitPriceMinor }) => {
    const price = unitPriceMinor ?? 0
    if (!Number.isSafeInteger(quantityMilliunits) || quantityMilliunits < 1 || !Number.isSafeInteger(price) || price < 0) {
      throw new Error('Enter a valid product quantity and price.')
    }
    return sum + Math.round((quantityMilliunits * price) / 1000)
  }, 0)
  if (!Number.isSafeInteger(total) || total > 99_999_999_999) {
    throw new Error('The product total is too large.')
  }
  return total
}

async function resolveProducts(
  input: MoneyAccountInput['products'],
  req?: Partial<PayloadRequest>,
  existingSnapshots = new Map<string, string>(),
) {
  const rows = input || []
  if (new Set(rows.map(({ productId }) => productId)).size !== rows.length) {
    throw new Error('Choose each product only once.')
  }
  const payload = await getPayload({ config })
  return Promise.all(
    rows.map(async ({ productId, quantityMilliunits, unitPriceMinor }) => {
      const product = await payload.findByID({ collection: 'products', id: productId, req })
      if (!product.active && !existingSnapshots.has(product.id)) {
        throw new Error('Inactive products cannot be added to a new record.')
      }
      return {
        product: product.id,
        productSnapshot: { name: existingSnapshots.get(product.id) || product.nameEnglish },
        quantityMilliunits,
        unitPriceMinor: unitPriceMinor ?? product.unitCostMinor ?? 0,
      }
    }),
  )
}

async function existingAccountByKey(key: string, req?: Partial<PayloadRequest>) {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'money-accounts',
    limit: 1,
    req,
    where: { idempotencyKey: { equals: key } },
  })
  return result.docs[0] || null
}

async function allocateRecordNumber(direction: MoneyDirection, req?: Partial<PayloadRequest>) {
  const payload = await getPayload({ config })
  const prefix = direction === 'owedToUs' ? 'MOU-' : 'MWO-'
  const result = await payload.find({
    collection: 'money-accounts',
    limit: 1,
    req,
    sort: '-recordNumber',
    where: { recordNumber: { like: prefix } },
  })
  const previous = result.docs[0]?.recordNumber
  const value = previous?.startsWith(prefix) ? Number(previous.slice(prefix.length)) + 1 : 1
  return `${prefix}${String(value).padStart(6, '0')}`
}

function validateDates(recordDate: string, dueDate: string | undefined, profile: Awaited<ReturnType<typeof currentMarket>>) {
  const recordISO = dateInputToISOString(recordDate, profile)
  if (recordDate > todayDateInput(profile)) throw new Error('The record date cannot be in the future.')
  const dueISO = dueDate ? dateInputToISOString(dueDate, profile) : undefined
  if (dueDate && dueDate < recordDate) throw new Error('The due date cannot be before the record date.')
  return { dueISO, recordISO }
}

async function createAccountData(input: MoneyAccountInput, req?: Partial<PayloadRequest>) {
  if (!allowedKind(input.direction, input.kind)) throw new Error('Choose a valid record type.')
  if (input.openingCashAccount && !isLoan(input.kind)) throw new Error('Choose Cash or Bank only for a loan.')
  const profile = await currentMarket(req)
  const person = await activePerson(input.personId, req)
  let invoiceId: string | undefined
  let originalAmountMinor = input.originalAmountMinor
  let recordDate = input.recordDate

  const payload = await getPayload({ config })
  if (input.stockPurchaseId) {
    if (input.direction !== 'weOwe' || input.kind !== 'supplierCredit' || input.invoiceId) {
      throw new Error('Only supplier credit can link a stock purchase.')
    }
    const purchase = await payload.findByID({ collection: 'stock-purchases', id: input.stockPurchaseId, req, depth: 0 })
    if (relationshipId(purchase.supplier) !== input.personId || purchase.directPaymentAccount) {
      throw new Error('The supplier does not match the purchase.')
    }
    const linked = await payload.count({ collection: 'money-additions', req, where: {
      stockPurchase: { equals: purchase.id }, status: { equals: 'confirmed' },
    } })
    if (linked.totalDocs) throw new Error('This purchase is already linked to another record.')
    originalAmountMinor = purchase.totalMinor
    recordDate = toMarketDateInput(purchase.supplierDate ?? purchase.postedAt, profile)
  }
  if (input.invoiceId) {
    if (input.direction !== 'owedToUs' || input.kind !== 'unpaidInvoice') {
      throw new Error('Only an unpaid-invoice record can link an invoice.')
    }
    const invoice = await payload.findByID({ collection: 'invoices', id: input.invoiceId, req, depth: 0 })
    invoiceId = invoice.id
    await ensureCreditPaymentEditable(invoiceId, req, payload)
    if (invoice.bankPending && (await findInvoiceReceiptPostings(payload, [invoiceId], req)).has(invoiceId)) {
      throw new Error('This invoice has a confirmed deposit. Record any remaining bank payment in Cash Summary.')
    }
    originalAmountMinor = invoiceCollectionAmount(invoice, input.excludeInvoiceVat)
    recordDate = toMarketDateInput(invoice.issuedAt, profile)
  }
  const products =
    !input.stockPurchaseId && supportsPayableProducts(input.direction, input.kind)
      ? await resolveProducts(input.products, req)
      : []
  if (products.length) originalAmountMinor = productRowsTotal(products)
  if (!Number.isSafeInteger(originalAmountMinor) || originalAmountMinor! < 1) {
    throw new Error('Enter an amount greater than zero.')
  }
  const { dueISO, recordISO } = validateDates(recordDate, input.dueDate, profile)

  return {
    countryCode: profile.countryCode,
    currencyCode: profile.currencyCode,
    currencyMinorUnitDigits: profile.minorUnitDigits,
    direction: input.direction,
    dueDate: dueISO,
    idempotencyKey: input.idempotencyKey,
    title: optional(input.title),
    openingCashAccount: input.openingCashAccount,
    invoice: invoiceId,
    stockPurchase: input.stockPurchaseId,
    kind: input.kind,
    note: optional(input.note),
    originalAmountMinor: originalAmountMinor!,
    person: person.id,
    personSnapshot: { name: person.name, phone: optional(person.phone) },
    products,
    recordDate: recordISO,
    reference: optional(input.reference),
    status: 'confirmed' as const,
    timeZone: profile.timeZone,
  }
}

function uniqueError(error: unknown) {
  return /duplicate|unique|constraint/i.test(error instanceof Error ? error.message : String(error))
}

async function findInvoiceMoneyAccount(invoiceId: string, req?: Partial<PayloadRequest>) {
  const payload = req?.payload ?? await getPayload({ config })
  const { docs: [account] } = await payload.find({
    collection: 'money-accounts', depth: 0, limit: 1, req,
    where: { invoice: { equals: invoiceId } },
  })
  return account
}

export async function createMoneyAccount(
  input: MoneyAccountInput,
  req?: Partial<PayloadRequest>,
): Promise<MoneyAccount> {
  if ((input.invoiceId || input.openingCashAccount) && req?.transactionID == null) {
    return cashTransaction((transaction) => createMoneyAccount(input, transaction))
  }
  const duplicate = await existingAccountByKey(input.idempotencyKey, req)
  if (duplicate) return duplicate
  const payload = await getPayload({ config })
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let account: MoneyAccount
    try {
      if (input.invoiceId && (await findInvoiceMoneyAccount(input.invoiceId, req))) {
        throw new Error('This invoice is already being tracked.')
      }
      account = await payload.create({
        collection: 'money-accounts',
        data: {
          ...(await createAccountData(input, req)),
          recordNumber: await allocateRecordNumber(input.direction, req),
        },
        req,
      })
    } catch (error) {
      const existing = await existingAccountByKey(input.idempotencyKey, req)
      if (existing) return existing
      if (!uniqueError(error) || attempt === 4) throw error
      continue
    }
    if (account.openingCashAccount) {
      await postMoneyAdvance({ payload, transactionID: req?.transactionID }, account,
        account.id, account.recordDate, account.originalAmountMinor, account.openingCashAccount)
    }
    return account
  }
  throw new Error('Unable to create a unique record number.')
}

export async function restoreInvoiceMoneyAccount(input: MoneyAccountInput, revision: string): Promise<MoneyAccount> {
  if (!input.invoiceId || input.direction !== 'owedToUs' || input.kind !== 'unpaidInvoice') {
    throw new Error('Choose an invoice with a voided balance to restore.')
  }
  const invoiceId = input.invoiceId
  return cashTransaction(async (req) => {
    const account = await findInvoiceMoneyAccount(invoiceId, req)
    const voidedAt = account?.voidedAt ?? (account?.status === 'voided' ? account.updatedAt : undefined)
    if (!account || voidedAt !== revision) {
      throw new Error('This balance has changed. Refresh Money to Receive and try again.')
    }
    // Each void event can be restored once. Keep the original creation key for sale retries.
    if (account.status === 'confirmed') return account
    if ((await confirmedPayments(account.id, req)).length) {
      throw new Error('Void the record payments before restoring this balance.')
    }
    const data = await createAccountData(input, req)
    return req.payload.update({
      collection: 'money-accounts', id: account.id, req,
      data: { ...data, idempotencyKey: account.idempotencyKey, voidedAt },
    })
  })
}

async function confirmedPayments(accountId: string, req?: Partial<PayloadRequest>) {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'money-payments',
    pagination: false,
    req,
    where: {
      and: [{ account: { equals: accountId } }, { status: { equals: 'confirmed' } }],
    },
  })
  return result.docs
}

export async function updateMoneyRecordDetails(id: string, input: MoneyRecordDetails) {
  const recordId = z.uuid().parse(id)
  const { title, reference, note } = moneyRecordDetailsSchema.parse(input)
  return cashTransaction(async (req) => {
    const account = await req.payload.findByID({ collection: 'money-accounts', id: recordId, req, depth: 0 })
    if (account.status !== 'confirmed') throw new Error('A voided record cannot be edited.')
    return req.payload.update({
      collection: 'money-accounts', id: recordId, req, depth: 0,
      data: { title: title || null, reference: reference || null, note: note || null },
    })
  })
}

export async function updateMoneyAccount(
  id: string,
  input: MoneyAccountUpdateInput,
): Promise<MoneyAccount> {
  return cashTransaction((req) => saveMoneyAccountEdit(id, input, req))
}

async function saveMoneyAccountEdit(id: string, input: MoneyAccountUpdateInput, req: CashRequest): Promise<MoneyAccount> {
  const { payload } = req
  const current = await payload.findByID({ collection: 'money-accounts', id, req, depth: 0 })
  if (current.status !== 'confirmed') throw new Error('A voided record cannot be edited.')
  if (current.stockPurchase) throw new Error('This balance comes from a posted stock purchase.')
  if (current.openingCashAccount && input.kind !== current.kind) throw new Error('The loan type cannot change after a cash movement.')
  const currentPersonId = relationshipId(current.person)
  const person = input.personId === currentPersonId ? null : await activePerson(input.personId, req)
  const profile = getDocumentMarket(current)
  const { dueISO, recordISO } = validateDates(input.recordDate, input.dueDate, profile)
  const payments = await confirmedPayments(id, req)
  const additions = await getRecordAdditions(payload, current, req)
  if ((payments.length || additions.length || current.openingCashAccount) && person) {
    throw new Error('The person cannot change after recording entries.')
  }
  if (input.kind !== current.kind && additions.some((entry) => entry.stockPurchase)) {
    throw new Error('This record has linked purchases. Edit them on the purchase page.')
  }
  if (input.kind !== current.kind && additions.some((entry) => entry.cashAccount)) {
    throw new Error('The loan type cannot change after a cash movement.')
  }
  const paidMinor = payments.reduce((sum, payment) => sum + payment.amountMinor, 0)
  if (!allowedKind(current.direction, input.kind)) throw new Error('Choose a valid record type.')
  const products =
    supportsPayableProducts(current.direction, input.kind)
      ? await resolveProducts(
          input.products,
          req,
          new Map(
            (current.products || []).flatMap((row) => {
              const id = relationshipId(row.product)
              return id ? [[id, row.productSnapshot.name] as const] : []
            }),
          ),
        )
      : []
  const invoiceId = relationshipId(current.invoice)
  if (invoiceId) await ensureCreditPaymentEditable(invoiceId, req, payload)
  const invoice = invoiceId && input.excludeInvoiceVat !== undefined
    ? await payload.findByID({ collection: 'invoices', id: invoiceId, req, depth: 0 })
    : null
  const originalAmountMinor = invoiceId
    ? invoice ? invoiceCollectionAmount(invoice, input.excludeInvoiceVat) : current.originalAmountMinor
    : products.length
      ? productRowsTotal(products)
      : input.originalAmountMinor
  if (!originalAmountMinor || !Number.isSafeInteger(originalAmountMinor) || originalAmountMinor < 1 ||
    addedAmount(originalAmountMinor, additions) < paidMinor) {
    throw new Error('The amount cannot be less than money already paid.')
  }
  if (addedAmount(originalAmountMinor, additions) > maxMoneyMinor) throw new Error('The total is too large.')
  validateMoneyTimeline({ recordDate: recordISO, originalAmountMinor }, additions, payments)
  if (additions.some((entry) => entry.stockPurchase)) {
    allocateSupplierPayments({ ...current, originalAmountMinor, recordDate: recordISO }, additions, payments)
  }
  const updated = await payload.update({
    collection: 'money-accounts',
    id,
    req,
    data: {
      title: optional(input.title) ?? null,
      dueDate: dueISO ?? null,
      kind: current.invoice ? 'unpaidInvoice' : input.kind,
      note: optional(input.note) ?? null,
      ...(invoice || !invoiceId ? { originalAmountMinor } : {}),
      person: person?.id || currentPersonId,
      personSnapshot: person
        ? { name: person.name, phone: optional(person.phone) }
        : current.personSnapshot,
      products,
      recordDate: recordISO,
      reference: optional(input.reference) ?? null,
    },
  })
  if (current.openingCashAccount) {
    await postMoneyAdvance(req, updated, updated.id, updated.recordDate, updated.originalAmountMinor, current.openingCashAccount)
  }
  return updated
}

export async function voidMoneyAccount(id: string, reason: string): Promise<MoneyAccount> {
  return cashTransaction(async (req) => {
    const { payload } = req
    const account = await payload.findByID({ collection: 'money-accounts', id, req, depth: 0 })
    if (account.status !== 'confirmed') throw new Error('This record is already voided.')
    if (account.stockPurchase) throw new Error('A posted stock purchase balance cannot be voided.')
    const invoiceId = relationshipId(account.invoice)
    if (invoiceId) await ensureCreditPaymentEditable(invoiceId, req)
    if ((await confirmedPayments(id, req)).length) {
      throw new Error('Void the record payments before voiding this record.')
    }
    if ((await getRecordAdditions(payload, account, req)).some(({ status }) => status === 'confirmed')) {
      throw new Error('Void the added amounts before voiding this record.')
    }
    if (account.openingCashAccount) await postMoneyAdvance(req, account, id, account.recordDate, account.originalAmountMinor)
    return payload.update({
      collection: 'money-accounts', id, req, data: { status: 'voided', voidedAt: new Date().toISOString(), voidReason: reason.trim() },
    })
  })
}

async function existingPayment(key: string, req?: Partial<PayloadRequest>) {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'money-payments',
    limit: 1,
    req,
    where: { idempotencyKey: { equals: key } },
  })
  return result.docs[0] || null
}

function paymentDetails(input: MoneyPaymentInput, profile: ReturnType<typeof getDocumentMarket>) {
  if (input.paymentMethod === 'cash') return undefined
  if (input.paymentMethod === 'bank_transfer') {
    return {
      bankName: input.bankName,
      transactionReference: input.transactionReference,
      transferDate: dateInputToISOString(input.transferDate!, profile),
    }
  }
  if (input.paymentMethod === 'cheque') {
    return {
      bankName: input.bankName,
      chequeDate: dateInputToISOString(input.chequeDate!, profile),
      chequeNumber: input.chequeNumber,
    }
  }
  return { otherDescription: input.otherDescription, otherReference: optional(input.otherReference) }
}

function voucherInput(input: MoneyPaymentInput, account: MoneyAccount) {
  const base = {
    amountMinor: input.amountMinor,
    idempotencyKey: input.idempotencyKey,
    notes: optional(input.note),
    purpose: `Payment for ${account.recordNumber}`,
    receivedFrom: account.personSnapshot.name,
    voucherDate: input.paymentDate,
  }
  if (input.paymentMethod === 'cash') return { ...base, paymentMethod: 'cash' as const }
  if (input.paymentMethod === 'bank_transfer') {
    return {
      ...base,
      bankName: input.bankName!,
      paymentMethod: 'bank_transfer' as const,
      transactionReference: input.transactionReference!,
      transferDate: input.transferDate!,
    }
  }
  if (input.paymentMethod === 'cheque') {
    return {
      ...base,
      bankName: input.bankName!,
      chequeDate: input.chequeDate!,
      chequeNumber: input.chequeNumber!,
      paymentMethod: 'cheque' as const,
    }
  }
  return {
    ...base,
    otherDescription: input.otherDescription!,
    otherReference: optional(input.otherReference),
    paymentMethod: 'other' as const,
  }
}

export async function createMoneyPaymentInTransaction(
  input: MoneyPaymentInput,
  req: Partial<PayloadRequest>,
  invoiceReceiptVatMinor?: number,
  paymentGroupId?: string,
  stockPurchaseId?: string,
  requireProfitChoice = false,
): Promise<MoneyPayment> {
  const duplicate = await existingPayment(input.idempotencyKey, req)
  if (duplicate) return duplicate
  const payload = await getPayload({ config })
  const account = await payload.findByID({ collection: 'money-accounts', id: input.accountId, req })
  if (account.status !== 'confirmed') throw new Error('Payments cannot be added to a voided record.')
  if ((input.countInMoneyOut === false || input.registerMinor != null) && account.direction !== 'weOwe') {
    throw new Error('Only outgoing payments can be excluded from money out.')
  }
  const additions = await getRecordAdditions(payload, account, req)
  if ((account.stockPurchase || additions.some((entry) => entry.stockPurchase)) &&
      input.paymentMethod !== 'cash' && input.paymentMethod !== 'bank_transfer') {
    throw new Error('Choose Cash or Bank for this stock purchase payment.')
  }
  const profile = getDocumentMarket(account)
  const paymentDate = dateInputToISOString(input.paymentDate, profile)
  if (input.paymentDate < todayDateInput(profile, new Date(account.recordDate))) {
    throw new Error('The payment date cannot be before the record date.')
  }
  if (input.paymentDate > todayDateInput(profile)) throw new Error('The payment date cannot be in the future.')
  const payments = await confirmedPayments(account.id, req)
  const invoiceId = relationshipId(account.invoice)
  const notes = invoiceId ? await findCreditsForInvoices(payload, [invoiceId], req) : []
  if (notes.some(({ issuedAt }) => input.paymentDate < toMarketDateInput(issuedAt, profile))) {
    throw new Error('The payment date cannot be before an issued credit note.')
  }
  const credit = invoiceCreditBalance(invoiceId, creditBalances(notes))
  const limit = documentPaymentLimit(account.originalAmountMinor, credit)
  const remaining = addedAmount(limit, additions) - payments.reduce((sum, payment) => sum + payment.amountMinor, 0)
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 1 || input.amountMinor > remaining) {
    throw new Error('Payment cannot be greater than the remaining amount.')
  }
  if (additions.length) {
    validateMoneyTimeline({ ...account, originalAmountMinor: limit }, additions, [...payments, {
      paymentDate, amountMinor: input.amountMinor,
    }])
  }
  if (account.direction === 'weOwe' && requireProfitChoice && input.affectsProfit == null) {
    throw new Error('Choose whether the payment affects profit.')
  }
  if (account.direction !== 'weOwe' && input.affectsProfit != null) {
    throw new Error('Only outgoing payments can be expenses.')
  }
  const eligible = eligibleExpense(account, additions, payments, {
    id: 'new-payment', paymentDate, amountMinor: input.amountMinor, status: 'confirmed',
    createdAt: '9999-12-31T23:59:59.999Z', stockPurchase: stockPurchaseId,
  })
  if (input.expectedEligibleMinor != null && input.expectedEligibleMinor !== eligible) {
    throw new Error('The amount eligible for profit has changed. Refresh and review the payment.')
  }
  if (input.affectsProfit && !eligible && !paymentGroupId) {
    throw new Error('This payment is already accounted for or cannot be treated as an expense.')
  }
  if (input.createReceiptVoucher && account.direction !== 'owedToUs') {
    throw new Error('Receipt vouchers are only available for money received.')
  }
  const voucher = input.createReceiptVoucher
    ? await createIssuedReceiptVoucher(voucherInput(input, account), req)
    : undefined
  return payload.create({
    collection: 'money-payments',
    context: { invoiceReceiptVatMinor },
    data: {
      account: account.id,
      amountMinor: input.amountMinor,
      countryCode: account.countryCode,
      currencyCode: account.currencyCode,
      currencyMinorUnitDigits: account.currencyMinorUnitDigits,
      direction: account.direction,
      idempotencyKey: input.idempotencyKey,
      note: optional(input.note),
      paymentDate,
      paymentDetails: paymentDetails(input, profile),
      paymentGroupId,
      stockPurchase: stockPurchaseId,
      affectsProfit: account.direction === 'weOwe' ? !!input.affectsProfit && eligible > 0 : undefined,
      profitExpenseMinor: account.direction === 'weOwe' ? input.affectsProfit ? eligible : 0 : undefined,
      registerMinor: input.registerMinor ?? (account.direction === 'weOwe' && input.countInMoneyOut !== false
        ? input.paymentMethod === 'cash' ? input.amountMinor : 0
        : undefined),
      excludeFromCash: input.registerMinor == null && input.countInMoneyOut === false,
      paymentMethod: input.paymentMethod,
      personSnapshot: { name: account.personSnapshot.name },
      receiptVoucher: voucher?.id,
      reference: optional(input.reference),
      status: 'confirmed',
      timeZone: account.timeZone,
    },
    req,
  })
}

export async function createMoneyPayment(input: MoneyPaymentInput, requireProfitChoice = false): Promise<MoneyPayment> {
  const duplicate = await existingPayment(input.idempotencyKey)
  if (duplicate) return duplicate
  const payload = await getPayload({ config })
  const transactionID = await payload.db.beginTransaction()
  const req = transactionID === null ? { payload } : { payload, transactionID }
  try {
    const payment = await createMoneyPaymentInTransaction(input, req, undefined, undefined, undefined, requireProfitChoice)
    if (transactionID !== null) await payload.db.commitTransaction(transactionID)
    return payment
  } catch (error) {
    if (transactionID !== null) await payload.db.rollbackTransaction(transactionID).catch(() => undefined)
    const existing = await existingPayment(input.idempotencyKey)
    if (existing) return existing
    throw error
  }
}

export async function updateReceivedMoneyPaymentAmount({ paymentId, expectedAmountMinor, amountMinor }: MoneyPaymentAmountInput) {
  return cashTransaction(async (req) => {
    const { payload } = req
    const payment = await payload.findByID({ collection: 'money-payments', id: paymentId, req, depth: 0 })
    const accountId = relationshipId(payment.account)
    if (payment.paymentGroupId) throw new Error('Void the split payment and record it again to change an allocation.')
    if (payment.status !== 'confirmed' || payment.direction !== 'owedToUs' || !accountId) {
      throw new Error('Choose a confirmed payment received.')
    }
    const account = await payload.findByID({ collection: 'money-accounts', id: accountId, req, depth: 0 })
    if (account.status !== 'confirmed' || account.direction !== 'owedToUs') {
      throw new Error('Choose an active Money to Receive record.')
    }
    const invoiceId = relationshipId(account.invoice)
    if (amountMinor === payment.amountMinor) return { payment, invoiceId }
    if (invoiceId) await ensureCreditPaymentEditable(invoiceId, req)
    if (payment.amountMinor !== expectedAmountMinor) throw new Error('This payment changed. Refresh and open it again.')

    const payments = await confirmedPayments(accountId, req)
    const otherPayments = payments.reduce((sum, item) => item.id === paymentId ? sum : sum + item.amountMinor, 0)
    const additions = await getRecordAdditions(payload, account, req)
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > addedAmount(account.originalAmountMinor, additions) - otherPayments) {
      throw new Error('Enter a positive amount within the balance available for this payment.')
    }
    validateMoneyTimeline(account, additions, payments.map((item) => item.id === paymentId ? { ...item, amountMinor } : item))

    const updated = await saveMoneyPaymentCorrection(req, account, payment, amountMinor, payment.note ?? null)
    return { payment: updated, invoiceId }
  })
}

export async function saveMoneyPaymentCorrection(
  req: CashRequest, account: MoneyAccount, payment: MoneyPayment, amountMinor: number, note: string | null, countInMoneyOut?: boolean, registerMinor?: number,
  profitExpenseMinor?: number,
) {
  const voucherId = relationshipId(payment.receiptVoucher)
  const replacement = voucherId
    ? await replacePaymentReceipt({ ...payment, note }, account, amountMinor, voucherId, req)
    : undefined
  const wasFullyCash = payment.paymentMethod === 'cash' && payment.registerMinor === payment.amountMinor
  if (registerMinor == null && countInMoneyOut == null && wasFullyCash) registerMinor = amountMinor
  return req.payload.update({ collection: 'money-payments', id: payment.id, req, depth: 0, data: {
    amountMinor, note,
    ...(profitExpenseMinor != null && { affectsProfit: profitExpenseMinor > 0, profitExpenseMinor }),
    ...(registerMinor != null ? { registerMinor, excludeFromCash: false }
      : countInMoneyOut !== undefined ? { excludeFromCash: !countInMoneyOut, registerMinor: null } : {}),
    ...(replacement && { receiptVoucher: replacement.id }),
  } })
}

async function replacePaymentReceipt(
  payment: MoneyPayment, account: MoneyAccount, amountMinor: number, voucherId: string, req: Partial<PayloadRequest>,
) {
  const market = getDocumentMarket(payment)
  const details = payment.paymentDetails
  const replacement = await createIssuedReceiptVoucher(voucherInput({
    accountId: account.id,
    amountMinor,
    bankName: details?.bankName ?? undefined,
    chequeDate: details?.chequeDate ? toMarketDateInput(details.chequeDate, market) : undefined,
    chequeNumber: details?.chequeNumber ?? undefined,
    idempotencyKey: randomUUID(),
    note: payment.note ?? undefined,
    otherDescription: details?.otherDescription ?? undefined,
    otherReference: details?.otherReference ?? undefined,
    paymentDate: toMarketDateInput(payment.paymentDate, market),
    paymentMethod: payment.paymentMethod,
    transactionReference: details?.transactionReference ?? undefined,
    transferDate: details?.transferDate ? toMarketDateInput(details.transferDate, market) : undefined,
  }, { ...account, personSnapshot: { ...account.personSnapshot, name: payment.personSnapshot.name } }), req)
  await voidReceiptVoucher(voucherId, `Payment corrected. Replaced by ${replacement.voucherNumber}.`, req, true)
  return replacement
}

export async function voidMoneyPayment(id: string, reason: string): Promise<MoneyPayment> {
  return cashTransaction(async (req) => {
    const { payload } = req
    const payment = await payload.findByID({ collection: 'money-payments', id, req, depth: 1 })
    if (payment.status === 'voided') return payment
    if (!reason.trim()) throw new Error('Enter a reason for voiding this payment.')
    const group = payment.paymentGroupId
      ? (await payload.find({
          collection: 'money-payments', depth: 1, pagination: false, req,
          where: { paymentGroupId: { equals: payment.paymentGroupId } },
        })).docs
      : [payment]
    for (const entry of group) {
      const account = typeof entry.account === 'string' ? null : entry.account
      const invoiceId = relationshipId(account?.invoice)
      if (invoiceId) await ensureCreditPaymentEditable(invoiceId, req)
      if (entry.status !== 'confirmed') throw new Error('This split payment has already changed.')
    }
    const voidedAt = new Date().toISOString()
    let result = payment
    for (const entry of group) {
      const voucherId = relationshipId(entry.receiptVoucher)
      if (voucherId) await voidReceiptVoucher(voucherId, reason, req, true)
      const updated = await payload.update({
        collection: 'money-payments', id: entry.id, req,
        data: { status: 'voided', voidedAt, voidReason: reason.trim() },
      })
      if (entry.id === id) result = updated
    }
    return result
  })
}

export function buildMoneyAccountViews(
  accounts: MoneyAccount[],
  payments: MoneyPayment[],
  now = new Date(),
  notes: InvoiceCreditNote[] = [],
  additions: MoneyAddition[] = [],
): MoneyAccountView[] {
  const balances = creditBalances(notes)
  const grouped = new Map<string, MoneyPayment[]>()
  const added = new Map<string, MoneyAddition[]>()
  for (const entry of additions) {
    const accountId = relationshipId(entry.account)
    if (!accountId) continue
    if (!added.has(accountId)) added.set(accountId, [])
    added.get(accountId)!.push(entry)
  }
  for (const payment of payments) {
    const accountId = relationshipId(payment.account)
    if (!accountId) continue
    if (!grouped.has(accountId)) grouped.set(accountId, [])
    grouped.get(accountId)!.push(payment)
  }
  return accounts.map((account) => {
    const accountPayments = (grouped.get(account.id) || []).sort(
      (a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime(),
    )
    const credit = invoiceCreditBalance(relationshipId(account.invoice), balances)
    const paidMinor = accountPayments
      .filter(({ status }) => status === 'confirmed')
      .reduce((sum, payment) => sum + payment.amountMinor, 0)
    const accountAdditions = added.get(account.id) ?? []
    const totalAddedMinor = addedAmount(account.originalAmountMinor, accountAdditions)
    const remainingMinor = account.status === 'voided' ? 0 : moneyBalance(totalAddedMinor, paidMinor, credit)
    const profile = getDocumentMarket(account)
    const overdue =
      remainingMinor > 0 && account.dueDate
        ? new Date(account.dueDate) < getPeriodBounds(profile, now).todayStart
        : false
    const hasStockPurchases = !!account.stockPurchase || accountAdditions.some((entry) => !!entry.stockPurchase)
    return {
      account,
      credit: balances.get(relationshipId(account.invoice) ?? ''),
      derivedStatus:
        account.status === 'voided'
          ? 'voided'
          : remainingMinor === 0
            ? 'paid'
            : overdue
              ? 'overdue'
              : 'open',
      additions: accountAdditions,
      hasStockPurchases,
      ...(hasStockPurchases && { supplierTimeline: {
        additions: accountAdditions.map(({ id, stockPurchase, status, entryDate, amountMinor, createdAt }) =>
          ({ id, stockPurchase: relationshipId(stockPurchase), status, entryDate, amountMinor, createdAt })),
        payments: accountPayments.map(({ id, stockPurchase, status, paymentDate, amountMinor, createdAt }) =>
          ({ id, stockPurchase: relationshipId(stockPurchase), status, paymentDate, amountMinor, createdAt })),
      } }),
      totalAddedMinor,
      paidMinor,
      payments: accountPayments,
      remainingMinor,
    }
  })
}

export async function getMoneyDashboard(direction: MoneyDirection, personId?: string): Promise<MoneyDashboard> {
  const payload = await getPayload({ config })
  const [accountResult, people, profile] = await Promise.all([
    payload.find({
      collection: 'money-accounts',
      depth: 1,
      pagination: false,
      sort: ['-recordDate', '-createdAt', '-id'],
      where: { direction: { equals: direction }, ...(personId && { person: { equals: personId } }) },
    }),
    getMoneyPeople(true),
    currentMarket(),
  ])
  const ids = accountResult.docs.map(({ id }) => id)
  const payments: MoneyPayment[] = []
  for (let index = 0; index < ids.length; index += 150) {
    const { docs } = await payload.find({
      collection: 'money-payments', depth: 0, pagination: false,
      where: { account: { in: ids.slice(index, index + 150) } },
    })
    payments.push(...docs)
  }
  const [notes, additions] = await Promise.all([
    findCreditsForInvoices(payload, accountResult.docs.flatMap(({ invoice }) => relationshipId(invoice) ?? [])),
    loadMoneyAdditions(payload, ids),
  ])
  const accounts = buildMoneyAccountViews(accountResult.docs, payments, new Date(), notes, additions)
  return {
    accounts,
    market: profile,
    people,
    summary: summarizeMoneyAccounts(accounts),
  }
}

export async function getMoneyOverview(direction: MoneyDirection, personId?: string): Promise<MoneyDashboard<MoneyRecordSummary>> {
  const dashboard = await getMoneyDashboard(direction, personId)
  return {
    ...dashboard,
    accounts: dashboard.accounts.map(({ account, credit, derivedStatus, paidMinor, remainingMinor, totalAddedMinor, hasStockPurchases, supplierTimeline }) => ({
      account, credit, derivedStatus, paidMinor, remainingMinor, totalAddedMinor, hasStockPurchases, supplierTimeline,
    })),
  }
}

export async function getAvailableMoneyInvoices(): Promise<MoneyInvoiceOption[]> {
  const payload = await getPayload({ config })
  const [invoices, accounts] = await Promise.all([
    payload.find({ collection: 'invoices', pagination: false, sort: '-issuedAt' }),
    payload.find({
      collection: 'money-accounts',
      depth: 0,
      pagination: false,
      select: { invoice: true },
      where: { invoice: { exists: true }, status: { equals: 'confirmed' } },
    }),
  ])
  const used = new Set(accounts.docs.map(({ invoice }) => relationshipId(invoice)).filter(Boolean))
  const [credits, received] = await Promise.all([
    findInvoiceCredits(payload),
    findInvoiceReceiptPostings(payload, invoices.docs.filter(({ bankPending }) => bankPending).map(({ id }) => id)),
  ])
  for (const id of received.keys()) used.add(id)
  for (const note of credits) {
    used.add(relationshipId(note.invoice))
    used.add(relationshipId(note.replacement))
  }
  return invoices.docs
    .filter(({ id }) => !used.has(id))
    .map((invoice) => ({
      customerName: invoice.customerSnapshotName || invoice.serviceBoardDetails?.customerName || invoice.buyer?.name || undefined,
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      issuedAt: invoice.issuedAt,
      totalMinor: invoice.totalMinor,
      vatMinor: invoice.vatMinor,
    }))
}

export async function getInvoiceMoneyAccount(invoiceId: string): Promise<MoneyAccountView | null> {
  const payload = await getPayload({ config })
  const accounts = await payload.find({
    collection: 'money-accounts',
    depth: 2,
    limit: 1,
    where: { invoice: { equals: invoiceId } },
  })
  const account = accounts.docs[0]
  if (!account) return null
  const payments = await payload.find({
    collection: 'money-payments',
    depth: 2,
    pagination: false,
    where: { account: { equals: account.id } },
  })
  const notes = await findCreditsForInvoices(payload, [invoiceId])
  const credit = invoiceCreditBalance(invoiceId, creditBalances(notes))
  const applied = documentPayments(payments.docs, documentPaymentLimit(account.originalAmountMinor, credit))
  return buildMoneyAccountViews([account], applied, new Date(), notes)[0] || null
}

export async function getInvoicePaymentSummaries(
  invoices: Pick<Invoice, 'id' | 'totalMinor' | 'bankPending'>[],
  { includeMethods = false } = {},
): Promise<Map<string, InvoicePaymentSummary>> {
  if (!invoices.length) return new Map()
  const payload = await getPayload({ config })
  const { docs: accounts } = await payload.find({
    collection: 'money-accounts',
    depth: 0,
    pagination: false,
    select: { invoice: true, originalAmountMinor: true, personSnapshot: true, status: true },
    where: { invoice: { in: invoices.map(({ id }) => id) } },
  })
  const accountsByInvoice = new Map(accounts.map((account) => [relationshipId(account.invoice), account]))
  const activeAccounts = accounts.filter(({ status }) => status === 'confirmed').map(({ id }) => id)
  const notes = await findCreditsForInvoices(payload, invoices.map(({ id }) => id))
  const balances = creditBalances(notes)
  const receiptSources = invoices
    .filter(({ id, bankPending }) => includeMethods || bankPending || balances.has(id) || accountsByInvoice.get(id)?.status === 'voided')
    .map(({ id }) => id)
  const [payments, receipts] = await Promise.all([
    activeAccounts.length ? payload.find({
      collection: 'money-payments', depth: 0, pagination: false,
      select: { account: true, amountMinor: true, paymentMethod: true, paymentDate: true, createdAt: true },
      sort: ['paymentDate', 'createdAt', 'id'],
      where: { account: { in: activeAccounts }, status: { equals: 'confirmed' } },
    }) : { docs: [] },
    findInvoiceReceiptPostings(payload, receiptSources),
  ])
  const paidByAccount = new Map<string, { amount: number; methods: Set<MoneyPaymentMethod> }>()
  const limits = new Map(accounts.map((account) => [account.id,
    documentPaymentLimit(account.originalAmountMinor, balances.get(relationshipId(account.invoice) ?? ''))]))
  for (const payment of payments.docs) {
    const accountId = relationshipId(payment.account)
    if (!accountId) continue
    const totals = paidByAccount.get(accountId) ?? { amount: 0, methods: new Set<MoneyPaymentMethod>() }
    const applied = Math.min(payment.amountMinor, (limits.get(accountId) ?? 0) - totals.amount)
    if (applied <= 0) continue
    totals.amount += applied
    if (includeMethods) totals.methods.add(payment.paymentMethod)
    paidByAccount.set(accountId, totals)
  }
  const replacements = new Map(notes.map((note) => [relationshipId(note.replacement), note]))
  return new Map(invoices.map((invoice) => {
    const account = accountsByInvoice.get(invoice.id)
    const paid = account ? paidByAccount.get(account.id) : undefined
    const postings = receipts.get(invoice.id)
    const receipt = postings ? totalInvoiceReceipts(postings) : undefined
    const receiptMinor = receipt ? receipt.cashMinor + receipt.bankMinor : 0
    const credit = balances.get(invoice.id)
    const summary: InvoicePaymentSummary = summarizeInvoicePayment(invoice, account, paid?.amount, receipt ? receiptMinor : undefined)
    if (credit) {
      const base = account?.status === 'confirmed' ? account.originalAmountMinor : invoice.totalMinor - credit.excludedVatMinor
      const collectible = Math.max(0, base - credit.reductionMinor)
      const settled = Math.min(collectible, Math.max(0, (paid?.amount ?? 0) + receiptMinor + credit.carriedMinor - credit.setAsideMinor))
      summary.paidMinor = settled
      summary.remainingMinor = collectible - settled
      summary.creditedMinor = credit.reductionMinor
      summary.fullyCredited = credit.reductionMinor > 0 && collectible === 0
      summary.personName = account?.personSnapshot.name
      summary.status = summary.remainingMinor === 0 ? 'paid' : settled > 0 ? 'partial' : 'unpaid'
    }
    if (includeMethods) {
      summary.methods = invoicePaymentMethods(receipt, paid?.methods ?? [], replacements.get(invoice.id))
      summary.bankPaymentPending = Boolean(invoice.bankPending && summary.remainingMinor > 0 && account?.status !== 'confirmed')
    }
    return [invoice.id, summary]
  }))
}

type MoneyLedgerRange = { start?: string; end?: string }

export async function getMoneyLedgerSummary(
  direction: MoneyDirection,
  range: MoneyLedgerRange,
  now = new Date(),
) {
  const payload = await getPayload({ config })
  const [accounts, payments, additions] = await Promise.all([
    payload.find({
      collection: 'money-accounts',
      depth: 0,
      pagination: false,
      where: { direction: { equals: direction } },
    }),
    payload.find({
      collection: 'money-payments',
      depth: 0,
      pagination: false,
      where: { direction: { equals: direction } },
    }),
    payload.find({ collection: 'money-additions', depth: 0, pagination: false }),
  ])
  const notes = await findInvoiceCredits(payload)
  const refunds = direction === 'weOwe' ? await getRefundsForNotes(payload, notes.map(({ id }) => id)) : []
  return summarizeMoneyLedger(accounts.docs, payments.docs, direction, range, now, notes, refunds, additions.docs)
}

export function summarizeMoneyLedger(
  accounts: MoneyAccount[],
  payments: MoneyPayment[],
  direction: MoneyDirection,
  range: MoneyLedgerRange,
  now: Date,
  notes: InvoiceCreditNote[] = [],
  refunds: InvoiceRefund[] = [],
  additions: MoneyAddition[] = [],
) {
  const start = range.start ? Date.parse(range.start) : -Infinity
  const end = Math.min(range.end ? Date.parse(range.end) : Infinity, now.getTime())
  const confirmedAccounts = accounts.filter(
    (account) =>
      account.status === 'confirmed' &&
      account.direction === direction &&
      Date.parse(account.recordDate) < end,
  )
  const datedNotes = notes.filter(({ issuedAt }) => Date.parse(issuedAt) < end)
  const balances = creditBalances(datedNotes)
  const totals = new Map(confirmedAccounts.map(({ id, originalAmountMinor }) => [id, { added: originalAmountMinor, paid: 0 }]))
  for (const entry of additions) {
    if (entry.status !== 'confirmed' || Date.parse(entry.entryDate) >= end) continue
    const record = totals.get(relationshipId(entry.account) ?? '')
    if (record) record.added += entry.amountMinor
  }
  let paidMinor = 0
  for (const payment of payments) {
    if (payment.status !== 'confirmed' || payment.direction !== direction) continue
    const paidAt = Date.parse(payment.paymentDate)
    if (paidAt >= end) continue
    const accountId = relationshipId(payment.account)
    if (!accountId) continue
    const record = totals.get(accountId)
    if (!record) continue
    record.paid += payment.amountMinor
    if (paidAt >= start && !payment.excludeFromCash) paidMinor += payment.amountMinor
  }
  let remainingMinor = 0
  let invoiceRemainingMinor = 0
  for (const account of confirmedAccounts) {
    const { added, paid } = totals.get(account.id)!
    const credit = invoiceCreditBalance(relationshipId(account.invoice), balances)
    remainingMinor += moneyBalance(added, paid, credit)
    if (account.invoice) invoiceRemainingMinor += moneyBalance(account.originalAmountMinor, paid, credit)
  }
  if (direction === 'weOwe') {
    const dueByNote = new Map(datedNotes.map(({ id, refundDueMinor }) => [id, refundDueMinor]))
    for (const refund of refunds) {
      const noteId = relationshipId(refund.note)
      const paidAt = Date.parse(refund.paidAt)
      if (!noteId || !dueByNote.has(noteId) || paidAt >= end) continue
      dueByNote.set(noteId, dueByNote.get(noteId)! - refund.amountMinor)
      if (paidAt >= start) paidMinor += refund.amountMinor
    }
    for (const due of dueByNote.values()) remainingMinor += Math.max(0, due)
  }
  return { paidMinor, remainingMinor, invoiceRemainingMinor }
}

export function moneyProductId(product: string | Product) {
  return relationshipId(product)
}
