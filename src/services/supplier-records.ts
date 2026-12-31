import { randomUUID } from 'node:crypto'

import { dateInputToISOString, toMarketDateInput } from '@/lib/calendar'
import { getDocumentMarket } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import { addedAmount, maxMoneyMinor, purchaseEntryDescription } from '@/lib/money-ledger'
import type { StockPurchase } from '@/payload-types'

import { createMoneyAccount, getMoneyOverview } from './money'
import { getRecordAdditions } from './money-additions'
import type { StockRequest } from './stock-ledger'

export async function getSupplierRecordOptions(personId: string) {
  const { accounts } = await getMoneyOverview('weOwe', personId)
  return accounts.filter(({ account }) => account.status === 'confirmed' && account.kind === 'supplierCredit')
    .map(({ account, remainingMinor }) => ({
      id: account.id, number: account.recordNumber, name: account.title || account.reference,
      remainingMinor, dueDate: account.dueDate,
    }))
    .sort((a, b) => Number(!a.remainingMinor) - Number(!b.remainingMinor))
}

export async function linkSupplierPurchase(req: StockRequest, purchase: StockPurchase, recordId?: string, dueDate?: string) {
  const personId = moneyRelationId(purchase.supplier)
  if (!personId) throw new Error('Select a supplier before choosing a record.')
  const market = getDocumentMarket(purchase)
  const recordDate = toMarketDateInput(purchase.supplierDate ?? purchase.postedAt, market)
  if (!recordId) {
    return createMoneyAccount({
      direction: 'weOwe', kind: 'supplierCredit', stockPurchaseId: purchase.id, personId, recordDate, dueDate,
      idempotencyKey: 'stock-account:' + purchase.id + ':' + randomUUID(), reference: purchase.number, note: purchase.note ?? undefined,
    }, req)
  }
  const account = await req.payload.findByID({ collection: 'money-accounts', id: recordId, depth: 0, req })
  if (account.status !== 'confirmed' || account.kind !== 'supplierCredit' || account.direction !== 'weOwe' ||
      account.countryCode !== purchase.countryCode || moneyRelationId(account.person) !== personId) {
    throw new Error('Choose a supplier record for this person.')
  }
  const entryDate = dateInputToISOString(recordDate, market)
  if (entryDate < account.recordDate) throw new Error('The purchase cannot predate the supplier record.')
  const additions = await getRecordAdditions(req.payload, account, req)
  if (addedAmount(account.originalAmountMinor, additions) + purchase.totalMinor > maxMoneyMinor) {
    throw new Error('The supplier record total is too large.')
  }
  await req.payload.create({
    collection: 'money-additions', req, depth: 0,
    data: {
      idempotencyKey: 'stock-addition:' + purchase.id + ':' + randomUUID(), account: account.id,
      stockPurchase: purchase.id, entryDate, amountMinor: purchase.totalMinor, status: 'confirmed',
      description: purchaseEntryDescription(purchase.number, purchase.note),
    },
  })
  return account
}
