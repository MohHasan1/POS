import { paymentFunding } from '@/lib/payment-funding'
import { fillUnpricedCountStock } from './stock-count-cost'
import { assertCountRequestAvailable } from './stock-count-purge'
import config from '@payload-config'
import { getPayload } from 'payload'

import { dateInputToISOString, marketDateKey, todayDateInput } from '@/lib/calendar'
import {
  checkedStockAmount, checkoutPurchaseLot, maxStockAmount, proportionalStockCost, purchaseAmounts, purchaseLineTotal,
  stockPurchaseSchema, stockUnitIdentity, stockUnits, maxStockPieces,
  type StockPurchaseInput,
} from '@/lib/stock'
import { allocateStockCharges, purchaseStockCost } from '@/lib/stock-charges'
import type { MarketProfile } from '@/lib/market'
import type { PurchaseCorrectionInput } from '@/lib/stock'
import { moneyRelationId } from '@/lib/money-accounts'
import { linkSupplierPurchase } from './supplier-records'
import { savePurchaseCharges } from './stock-charges'
import type { Product, StockPurchase } from '@/payload-types'

import { postDirectStockPayment } from './cash-postings'
import { activePerson, createMoneyPaymentInTransaction } from './money'
import { areShopSettingsComplete, marketContextFromSettings } from './settings'
import {
  getTrackedProduct, prepareStockMovement, resolveStockUnit, saveStockMovement, stockPerson,
  withStockTransaction, type StockRequest,
} from './stock-ledger'

export async function getRestockPrices(products: Product[]): Promise<Record<string, number>> {
  if (!products.length) return {}
  const payload = await getPayload({ config })
  const latest = new Map<string, StockPurchase['items']>()
  const ids = products.map(({ id }) => id)
  const wanted = new Set(ids)
  for (let page = 1; latest.size < ids.length; page++) {
    const result = await payload.find({
      collection: 'stock-purchases', depth: 0, limit: 50, page,
      sort: ['-postedAt', '-number'], where: { 'items.product': { in: ids } },
      select: { items: { product: true, unitKey: true, unitPriceMinor: true, piecesPerUnit: true, lineTotalMinor: true, quantity: true } },
    })
    for (const { items } of result.docs) {
      const byProduct = new Map<string, StockPurchase['items']>()
      for (const item of items) {
        const id = typeof item.product === 'string' ? item.product : item.product.id
        if (!wanted.has(id) || latest.has(id)) continue
        const rows = byProduct.get(id) ?? []
        rows.push(item)
        byProduct.set(id, rows)
      }
      for (const [id, rows] of byProduct) latest.set(id, rows)
    }
    if (!result.hasNextPage) break
  }
  const prices: Record<string, number> = {}
  for (const product of products) {
    const last = latest.get(product.id)
    for (const unit of stockUnits(product).filter(({ buy }) => buy)) {
      const reference = last?.find(({ unitKey }) => unitKey === unit.key) ?? last?.at(-1)
      const price = reference
        ? proportionalStockCost(purchaseLineTotal(reference), unit.pieces, reference.quantity * reference.piecesPerUnit)
        : unit.fallbackCostMinor
      if (price != null && price <= maxStockAmount) prices[stockUnitIdentity(product.id, unit.key)] = price
    }
  }
  return prices
}

type PurchaseToPost = Omit<StockPurchaseInput, 'items'> & {
  items: (StockPurchaseInput['items'][number] & { id?: string; lineTotalMinor?: number })[]
}

export async function preparePurchaseItems(
  req: StockRequest, purchase: PurchaseToPost | PurchaseCorrectionInput, profile: MarketProfile, previous?: StockPurchase,
) {
  const items: StockPurchase['items'] = []
  const seen = new Set<string>()
  let totalMinor = 0
  let excludedVatMinor = 0
  const usedIds = new Set<string>()
  for (const row of purchase.items) {
    const original = row.id ? previous?.items.find((item) => item.id === row.id) : undefined
    if (row.id) {
      if (usedIds.has(row.id) || !original) throw new Error('Choose a valid purchase line.')
      usedIds.add(row.id)
    }
    const unchanged = original && moneyRelationId(original.product) === row.productId && original.unitKey === row.unitKey
    const product = unchanged ? undefined : await getTrackedProduct(row.productId, req)
    const unit = product ? resolveStockUnit(product, row.unitKey, 'buy') : undefined
    const productId = row.productId
    const key = productId + ':' + row.unitKey
    if (seen.has(key)) throw new Error('Combine duplicate purchase rows for the same product and unit.')
    seen.add(key)
    const excluded = row.excludedVatMinor ?? 0
    if (profile.taxMode === 'none' && excluded) throw new Error('Purchase VAT is unavailable in this market.')
    const piecesPerUnit = unit?.pieces ?? original!.piecesPerUnit
    if (row.quantity * piecesPerUnit > maxStockPieces) throw new Error('The purchase quantity is too large.')
    const amounts = purchaseAmounts(row.quantity, row.unitPriceMinor, excluded, row.lineTotalMinor)
    totalMinor = checkedStockAmount(totalMinor + amounts.totalMinor)
    excludedVatMinor += excluded
    items.push({
      id: original?.id, product: productId, productName: product?.nameEnglish ?? original!.productName,
      sku: product ? product.sku : original?.sku,
      unitKey: row.unitKey, unitName: unit?.name ?? original!.unitName,
      piecesPerUnit, quantity: row.quantity,
      unitPriceMinor: row.unitPriceMinor, lineTotalMinor: row.lineTotalMinor, excludedVatMinor: excluded,
    })
  }
  const shares = allocateStockCharges(items.map((item) => ({
    productId: moneyRelationId(item.product)!, quantity: item.quantity, piecesPerUnit: item.piecesPerUnit,
  })), purchase.charges ?? [])
  for (const [index, item] of items.entries()) item.chargeMinor = shares[index]
  checkedStockAmount(items.reduce((sum, item) => sum + purchaseStockCost(item), 0))
  return { items, totalMinor, excludedVatMinor }
}

export async function postStockPurchase(input: StockPurchaseInput) {
  const purchase = stockPurchaseSchema.parse(input)
  return withStockTransaction((req) => postStockPurchaseInTransaction(req, purchase))
}

export async function postStockPurchaseInTransaction(
  req: StockRequest, purchase: PurchaseToPost, { now = new Date(), salePieces }:
  { now?: Date; salePieces?: ReadonlyMap<string, number> } = {},
) {
  const { payload } = req
  const existing = await payload.findByID({ collection: 'stock-purchases', id: purchase.id, req, depth: 0, disableErrors: true })
  if (existing) {
    if (salePieces || existing.checkoutInvoice) throw new Error('This purchase is already recorded.')
    return existing
  }
  await assertCountRequestAvailable(req, purchase.id)
  const stockEntry = await payload.findByID({
    collection: 'stock-movements', id: purchase.id, req, depth: 0, disableErrors: true,
  })
  if (stockEntry) throw new Error('This restock is already recorded as an inventory adjustment.')
  const settings = await payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })
  if (!areShopSettingsComplete(settings)) throw new Error('Complete business setup before recording purchases.')
  const { profile } = marketContextFromSettings(settings)
  const today = todayDateInput(profile, now)
  if (purchase.supplierDate && purchase.supplierDate > today) throw new Error('The supplier invoice date cannot be in the future.')
  const supplier = purchase.supplierId ? await activePerson(purchase.supplierId, req) : undefined
  if (purchase.paymentMode !== 'paid' && !supplier) throw new Error('Choose a supplier when a balance remains.')
  const prefix = 'PUR-' + marketDateKey(now, profile) + '-'
  const { docs: [previous] } = await payload.find({
    collection: 'stock-purchases', req, depth: 0, limit: 1, sort: '-number',
    where: { number: { like: prefix } },
  })
  const sequence = previous?.number.startsWith(prefix) ? Number(previous.number.slice(prefix.length)) + 1 : 1
  const { items, totalMinor, excludedVatMinor } = await preparePurchaseItems(req, purchase, profile)
  if (purchase.supplierRecordId && (!supplier || !totalMinor)) throw new Error('Choose a supplier and enter a purchase amount.')
  const paid = purchase.paymentMode === 'paid' ? totalMinor : purchase.paidMinor ?? 0
  if ((purchase.paymentMode === 'partial' && (paid < 1 || paid >= totalMinor)) ||
    (purchase.paymentMode === 'later' && (paid !== 0 || totalMinor === 0))) {
    throw new Error('Enter a valid payment amount for this purchase.')
  }
  if (purchase.registerMinor != null) paymentFunding(paid, purchase.paymentAccount, purchase.registerMinor)
  if (paid && !purchase.paymentAccount) throw new Error('Choose Cash or Bank for this payment.')
  if (paid && supplier && purchase.paymentAccount === 'bank' && (!purchase.bankName || !purchase.transactionReference)) {
    throw new Error('Enter the bank name and transaction reference.')
  }
  const record = await payload.create({
    collection: 'stock-purchases', req, depth: 0,
    data: {
      id: purchase.id, number: prefix + String(sequence).padStart(6, '0'), postedAt: now.toISOString(),
      supplier: supplier?.id, supplierName: supplier?.name, reference: purchase.reference, note: purchase.note,
      supplierDate: dateInputToISOString(purchase.supplierDate ?? today, profile),
      countryCode: profile.countryCode, currencyCode: profile.currencyCode,
      currencyMinorUnitDigits: profile.minorUnitDigits, timeZone: profile.timeZone,
      totalMinor, excludedVatMinor, items,
      registerMinor: !supplier && paid ? purchase.registerMinor : undefined,
      excludeFromCash: !supplier && purchase.registerMinor == null && purchase.countInMoneyOut === false,
      directPaymentAccount: !supplier && paid ? purchase.paymentAccount : undefined,
    },
  })
  const reservedByProduct = new Map<string, number>()
  for (const row of record.items) {
    const product = await getTrackedProduct(typeof row.product === 'string' ? row.product : row.product.id, req)
    const costMinor = purchaseStockCost(row)
    const pieces = row.quantity * row.piecesPerUnit
    let retainedPurchasePieces: number | undefined
    if (salePieces) {
      const reservedSoFar = reservedByProduct.get(product.id) ?? 0
      const lot = checkoutPurchaseLot(product.stockOnHand ?? 0, pieces, salePieces.get(product.id) ?? 0, reservedSoFar)
      reservedByProduct.set(product.id, reservedSoFar + lot.reserved)
      retainedPurchasePieces = lot.remainingPieces
    }
    const movement = await prepareStockMovement(req, product, pieces, record.postedAt,
      { kind: 'purchase', purchase: record.id, purchaseItemId: row.id, purchaseUnitKey: row.unitKey,
        purchasePiecesPerUnit: row.piecesPerUnit, retainedPurchasePieces, ...stockPerson(supplier) }, costMinor)
    await saveStockMovement(req, movement)
  }
  for (const productId of new Set(items.map(({ product }) => typeof product === 'string' ? product : product.id))) {
    await fillUnpricedCountStock(req, await getTrackedProduct(productId, req))
  }
  if (supplier && totalMinor) {
    const account = await linkSupplierPurchase(req, record, purchase.supplierRecordId, purchase.dueDate)
    if (paid) {
      await createMoneyPaymentInTransaction({
        accountId: account.id, amountMinor: paid, affectsProfit: false, registerMinor: purchase.registerMinor, countInMoneyOut: purchase.countInMoneyOut, idempotencyKey: 'stock-payment:' + record.id,
        paymentDate: today, paymentMethod: purchase.paymentAccount === 'bank' ? 'bank_transfer' : 'cash',
        bankName: purchase.bankName, transactionReference: purchase.transactionReference, transferDate: today,
      }, req, undefined, undefined, record.id)
    }
  } else if (record.directPaymentAccount) {
    await postDirectStockPayment(req, record, record.directPaymentAccount)
  }
  await savePurchaseCharges(req, record, purchase.charges ?? [])
  return record
}
