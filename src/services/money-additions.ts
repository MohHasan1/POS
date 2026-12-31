import type { Payload, PayloadRequest } from 'payload'

import { dateInputToISOString, todayDateInput } from '@/lib/calendar'
import { getDocumentMarket } from '@/lib/market'
import { isLoan, moneyRelationId } from '@/lib/money-accounts'
import { addedAmount, documentPaymentLimit, maxMoneyMinor, validateMoneyTimeline } from '@/lib/money-ledger'
import type { MoneyAdditionInput } from '@/lib/money-types'
import type { MoneyAccount, MoneyAddition } from '@/payload-types'

import { postMoneyAdvance, type CashRequest } from './cash-postings'
import { cashTransaction } from './cash-report'
import { creditBalances, findCreditsForInvoices, invoiceCreditBalance } from './invoice-credit-balances'

export async function loadMoneyAdditions(payload: Payload, ids: string[], req?: Partial<PayloadRequest>) {
  const result: MoneyAddition[] = []
  for (let index = 0; index < ids.length; index += 150) {
    const { docs } = await payload.find({
      collection: 'money-additions', depth: 0, pagination: false, req,
      where: { account: { in: ids.slice(index, index + 150) } },
    })
    result.push(...docs)
  }
  return result
}

export async function getRecordAdditions(payload: Payload, account: MoneyAccount, req?: Partial<PayloadRequest>) {
  return loadMoneyAdditions(payload, [account.id], req)
}

async function confirmedAccount(req: CashRequest, id: string) {
  const account = await req.payload.findByID({ collection: 'money-accounts', id, req, depth: 0 })
  if (account.status !== 'confirmed') throw new Error('This record is voided.')
  return account
}

export async function addMoneyAmount(input: MoneyAdditionInput) {
  return cashTransaction(async (req) => {
    const { payload } = req
    const { docs: [previous] } = await payload.find({
      collection: 'money-additions', req, depth: 0, limit: 1,
      where: { idempotencyKey: { equals: input.idempotencyKey } },
    })
    if (previous) {
      if (moneyRelationId(previous.account) !== input.accountId) throw new Error('This entry was already saved on another record.')
      return previous
    }
    const account = await confirmedAccount(req, input.accountId)
    const market = getDocumentMarket(account)
    const entryDate = dateInputToISOString(input.entryDate, market)
    if (entryDate < account.recordDate || input.entryDate > todayDateInput(market)) {
      throw new Error('Choose a date from the opening date through today.')
    }
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new Error('Enter a positive amount.')
    if (!input.description.trim()) throw new Error('Enter a description.')
    if (input.cashAccount && !isLoan(account.kind)) throw new Error('Choose Cash or Bank only for a loan.')
    const entries = await getRecordAdditions(payload, account, req)
    if (addedAmount(account.originalAmountMinor, entries) + input.amountMinor > maxMoneyMinor) {
      throw new Error('The total is too large.')
    }
    const addition = await payload.create({
      collection: 'money-additions', req, depth: 0,
      data: {
        amountMinor: input.amountMinor, cashAccount: input.cashAccount, idempotencyKey: input.idempotencyKey,
        description: input.description.trim(), entryDate, account: account.id, status: 'confirmed',
      },
    })
    if (input.cashAccount) {
      await postMoneyAdvance(req, account, addition.id, entryDate, input.amountMinor, input.cashAccount)
    }
    return addition
  })
}

export async function voidMoneyAddition(id: string, reason: string) {
  return cashTransaction(async (req) => {
    const { payload } = req
    const entry = await payload.findByID({ collection: 'money-additions', id, req, depth: 0 })
    if (entry.status === 'voided') return entry
    if (entry.stockPurchase) throw new Error('Edit this amount on the purchase page.')
    if (!reason.trim()) throw new Error('Enter a reason for voiding this amount.')
    const account = await confirmedAccount(req, moneyRelationId(entry.account)!)
    const { docs: payments } = await payload.find({
      collection: 'money-payments', req, depth: 0, pagination: false,
      where: { account: { equals: account.id }, status: { equals: 'confirmed' } },
    })
    const remaining = (await getRecordAdditions(payload, account, req)).filter((item) => item.id !== id)
    const invoiceId = moneyRelationId(account.invoice)
    const notes = invoiceId ? await findCreditsForInvoices(payload, [invoiceId], req) : []
    const credit = invoiceCreditBalance(invoiceId, creditBalances(notes))
    validateMoneyTimeline({ ...account, originalAmountMinor: documentPaymentLimit(account.originalAmountMinor, credit) }, remaining, payments)
    const result = await payload.update({
      collection: 'money-additions', req, depth: 0, id,
      data: { status: 'voided', voidReason: reason.trim(), voidedAt: new Date().toISOString() },
    })
    if (entry.cashAccount) await postMoneyAdvance(req, account, id, entry.entryDate, entry.amountMinor)
    return result
  })
}
