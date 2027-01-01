import { createHash, randomUUID } from 'node:crypto'

import { dateInputToISOString, todayDateInput } from '@/lib/calendar'
import { getDocumentMarket } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import { purchaseCorrectionSchema, type PurchaseCorrectionInput } from '@/lib/stock'
import type { StockPurchase } from '@/payload-types'

import { postDirectStockPayment } from './cash-postings'
import { activePerson } from './money'
import { applyRecordCorrection, planRecordCorrection } from './purchase-record-corrections'
import { applyPurchaseStock, planPurchaseStock } from './purchase-stock'
import { chargeInputs, getPurchaseCharges, savePurchaseCharges } from './stock-charges'
import { withStockTransaction, type StockRequest } from './stock-ledger'
import { preparePurchaseItems } from './stock-purchases'

async function prepareCorrection(req: StockRequest, input: PurchaseCorrectionInput) {
  const purchase = await req.payload.findByID({ collection: 'stock-purchases', req, depth: 0, id: input.purchaseId })
  if (purchase.updatedAt !== input.expectedUpdatedAt) throw new Error('This purchase changed. Refresh and review it again.')
  const market = getDocumentMarket(purchase)
  if (input.supplierDate && input.supplierDate > todayDateInput(market)) throw new Error('The supplier date cannot be in the future.')
  const supplierId = input.supplierId ?? moneyRelationId(purchase.supplier)
  const supplier = supplierId && supplierId !== moneyRelationId(purchase.supplier)
    ? await activePerson(supplierId, req) : undefined
  const charges = await getPurchaseCharges(req, purchase.id)
  const oldCharges = chargeInputs(purchase, charges)
  const newCharges = input.charges ?? oldCharges
  const values = await preparePurchaseItems(req, { ...input, charges: newCharges }, market, purchase)
  const updated: StockPurchase = {
    ...purchase, ...values, supplier: supplierId ?? null,
    supplierName: supplier?.name ?? (supplierId ? purchase.supplierName : null),
    supplierDate: input.supplierDate ? dateInputToISOString(input.supplierDate, market) : purchase.supplierDate,
    reference: input.reference || null, note: input.note || null,
    registerMinor: purchase.directPaymentAccount ? input.registerMinor ?? purchase.registerMinor : null,
    excludeFromCash: input.registerMinor != null ? false : purchase.directPaymentAccount && input.countInMoneyOut !== undefined
      ? !input.countInMoneyOut : purchase.excludeFromCash,
    items: values.items.map((row) => ({ ...row, id: row.id ?? randomUUID() })),
  }
  const record = await planRecordCorrection(req, purchase, updated, input.supplierRecordId)
  if (!record.account && updated.supplier && !updated.directPaymentAccount && updated.totalMinor) {
    throw new Error('Link a supplier record before changing this purchase.')
  }
  const stock = await planPurchaseStock(req, purchase, updated)
  const direct = purchase.directPaymentAccount
  const paidFees = (fees: typeof newCharges) => fees.reduce((sum, fee) =>
    sum + (fee.method !== 'unpaid' && (fee.countInMoneyOut !== false || fee.registerMinor != null) ? fee.amountMinor : 0), 0)
  const beforeCash = direct && !purchase.excludeFromCash ? purchase.totalMinor : 0
  const afterCash = direct && !updated.excludeFromCash ? updated.totalMinor : 0
  const oldBalance = record.current?.view.remainingMinor ?? 0
  const newBalance = record.moving
    ? (record.destination?.view.remainingMinor ?? 0) + updated.totalMinor
    : record.account ? oldBalance + updated.totalMinor - purchase.totalMinor : 0
  const impact = {
    goodsBefore: purchase.totalMinor, goodsAfter: updated.totalMinor,
    balanceBefore: oldBalance, balanceAfter: newBalance, recordChanged: record.moving,
    paidBefore: record.paid, paidAfter: direct ? updated.totalMinor : record.paid,
    moneyOutChange: afterCash - beforeCash + paidFees(newCharges) - paidFees(oldCharges),
    direct, confirmDirectPayment: !!direct && (beforeCash !== afterCash || purchase.totalMinor !== updated.totalMinor || purchase.registerMinor !== updated.registerMinor),
    profitChange: stock.reduce((sum, plan) => sum + plan.profitChange, 0),
    stock: stock.map(({ product, before, onHand, oldValue, value }) => ({
      name: product.nameEnglish, before, onHand, oldValue, value,
    })),
  }
  const fingerprint = createHash('sha256').update(JSON.stringify({
    input: { ...input, confirmDirectPayment: undefined }, impact, charges, record: record.current, destination: record.destination,
    stock: stock.map(({ product, original, changes }) => [product.stockRevision, [...original.values()], changes]),
  })).digest('hex')
  return { purchase, updated, charges, oldCharges, newCharges, record, stock, preview: { ...impact, fingerprint } }
}

export async function previewPurchaseCorrection(input: PurchaseCorrectionInput) {
  const parsed = purchaseCorrectionSchema.parse(input)
  return withStockTransaction(async (req) => (await prepareCorrection(req, parsed)).preview)
}

export type PurchasePreview = Awaited<ReturnType<typeof previewPurchaseCorrection>>

export async function correctStockPurchase(input: PurchaseCorrectionInput, fingerprint: string) {
  const parsed = purchaseCorrectionSchema.parse(input)
  return withStockTransaction(async (req) => {
    const previous = await req.payload.findByID({
      collection: 'stock-purchase-revisions', req, id: parsed.requestId, depth: 0, disableErrors: true,
    })
    if (previous) {
      if (moneyRelationId(previous.purchase) !== input.purchaseId) throw new Error('This correction key is already in use.')
      return { id: input.purchaseId }
    }
    const { purchase, updated, charges, oldCharges, newCharges, record, stock, preview } = await prepareCorrection(req, parsed)
    if (preview.fingerprint !== fingerprint) throw new Error('The stock or payment details changed. Review this correction again.')
    if (preview.confirmDirectPayment && !parsed.confirmDirectPayment) throw new Error('Confirm the change to the original payment.')
    const saved = await req.payload.update({
      collection: 'stock-purchases', req, id: purchase.id, depth: 0,
      data: {
        items: updated.items, totalMinor: updated.totalMinor, excludedVatMinor: updated.excludedVatMinor,
        supplier: updated.supplier, supplierName: updated.supplierName, supplierDate: updated.supplierDate,
        reference: updated.reference, note: updated.note, registerMinor: updated.registerMinor, excludeFromCash: updated.excludeFromCash,
      },
    })
    await applyPurchaseStock(req, stock, saved.number)
    await applyRecordCorrection(req, saved, record)
    if (saved.directPaymentAccount) await postDirectStockPayment(req, saved, saved.directPaymentAccount)
    await savePurchaseCharges(req, saved, newCharges, charges)
    await req.payload.create({
      collection: 'stock-purchase-revisions', req, depth: 0,
      data: {
        id: parsed.requestId, purchase: saved.id,
        before: JSON.parse(JSON.stringify({ purchase, charges: oldCharges, account: record.account?.id })),
        after: JSON.parse(JSON.stringify({ purchase: saved, charges: newCharges, account: record.recordId, preview })),
      },
    })
    return { id: saved.id }
  })
}
