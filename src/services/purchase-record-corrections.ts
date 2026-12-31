import { moneyRelationId } from '@/lib/money-accounts'
import { addedAmount, maxMoneyMinor, purchaseEntryDescription, validateMoneyTimeline } from '@/lib/money-ledger'
import { dateInputToISOString, toMarketDateInput } from '@/lib/calendar'
import { getDocumentMarket } from '@/lib/market'
import { allocateSupplierPayments } from '@/lib/supplier-payments'
import type { StockPurchase } from '@/payload-types'

import { getMoneyRecord } from './money-record'
import { getPurchaseBalances } from './stock'
import type { StockRequest } from './stock-ledger'
import { linkSupplierPurchase } from './supplier-records'

export async function planRecordCorrection(req: StockRequest, purchase: StockPurchase, updated: StockPurchase, recordId?: string) {
  const [{ account, paid }] = await getPurchaseBalances(req.payload, [purchase], req)
  const current = account ? await getMoneyRecord(account.id, req) : undefined
  if (!current && purchase.supplier && purchase.totalMinor) throw new Error('The supplier record could not be found.')
  const supplier = moneyRelationId(updated.supplier)
  const moving = !!current && (account?.id !== recordId || moneyRelationId(account?.person) !== supplier)
  const opening = account && moneyRelationId(account.stockPurchase) === purchase.id
  const addition = current?.view.additions.find((row) => moneyRelationId(row.stockPurchase) === purchase.id)
  const payments = current?.view.payments.filter(({ status }) => status === 'confirmed') ?? []
  const market = getDocumentMarket(updated)
  const day = toMarketDateInput(updated.supplierDate ?? updated.postedAt, market)
  const entryDate = dateInputToISOString(day, market)
  const recordDate = opening ? entryDate : account?.recordDate
  if (current && (!supplier || !updated.totalMinor)) throw new Error('Choose a supplier and a positive purchase amount.')
  if (moving && paid) throw new Error('Correct payments for this purchase before moving it to another supplier record.')
  if (moving && opening && (current?.view.additions.length || payments.length)) {
    throw new Error('This delivery opened a record with other entries. Review those entries before moving the purchase.')
  }
  if (current && !moving && account) {
    if (paid > updated.totalMinor) throw new Error('Correct the payment before lowering this purchase total.')
    const originalAmountMinor = opening ? updated.totalMinor : account.originalAmountMinor
    if (opening && account.dueDate && entryDate > account.dueDate) throw new Error('The purchase date cannot be after the due date.')
    const additions = current.view.additions.map((entry) => entry.id === addition?.id
      ? { ...entry, entryDate, amountMinor: updated.totalMinor } : entry)
    if (addedAmount(originalAmountMinor, additions) > maxMoneyMinor) throw new Error('The supplier record total is too large.')
    const revised = { ...account, recordDate: recordDate!, originalAmountMinor }
    validateMoneyTimeline(revised, additions, payments)
    allocateSupplierPayments(revised, additions, payments)
  }
  const destination = moving && recordId ? await getMoneyRecord(recordId, req) : null
  if (moving && recordId && (!destination || destination.view.account.kind !== 'supplierCredit' ||
      destination.view.account.status !== 'confirmed' || moneyRelationId(destination.view.account.person) !== supplier ||
      destination.view.account.recordDate > entryDate)) {
    throw new Error('Choose a valid supplier record for this delivery.')
  }
  if (destination && addedAmount(destination.view.account.originalAmountMinor, destination.view.additions) + updated.totalMinor > maxMoneyMinor) {
    throw new Error('The supplier record total is too large.')
  }
  if (!account && recordId) throw new Error('A direct payment cannot be moved to a supplier record.')
  const description = addition?.description === purchaseEntryDescription(purchase.number, purchase.note)
    ? purchaseEntryDescription(updated.number, updated.note) : addition?.description
  const note = (account?.note ?? '') === (purchase.note ?? '') ? updated.note : account?.note
  return { account, paid, moving, opening, addition, current, destination, recordId, entryDate, description, note }
}

export async function applyRecordCorrection(req: StockRequest, purchase: StockPurchase, plan: Awaited<ReturnType<typeof planRecordCorrection>>) {
  const { account, moving, opening, addition, recordId } = plan
  if (!account) return
  if (moving) {
    const reason = 'Moved to another record during purchase correction'
    if (opening) {
      await req.payload.update({
        collection: 'money-accounts', id: account.id, req, depth: 0,
        data: { stockPurchase: null, status: 'voided', voidReason: reason, voidedAt: new Date().toISOString() },
      })
    } else if (addition) {
      await req.payload.update({
        collection: 'money-additions', id: addition.id, req, depth: 0,
        data: { stockPurchase: null, status: 'voided', voidReason: reason, voidedAt: new Date().toISOString() },
      })
    }
    await linkSupplierPurchase(req, purchase, recordId)
  } else if (opening) {
    await req.payload.update({
      collection: 'money-accounts', id: account.id, req, depth: 0,
      data: { originalAmountMinor: purchase.totalMinor, recordDate: plan.entryDate, note: plan.note },
    })
  } else if (addition) {
    await req.payload.update({
      collection: 'money-additions', id: addition.id, req, depth: 0,
      data: { amountMinor: purchase.totalMinor, entryDate: plan.entryDate, description: plan.description },
    })
  }
}
