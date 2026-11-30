import config from '@payload-config'
import { getPayload, type Payload, type Where } from 'payload'

import {
  baseStockUnit, checkedStockAmount, generatedCodePrefix, stockCountSchema, stockSettingsSchema,
  type StockCountInput, type StockSettingsInput,
} from '@/lib/stock'
import type { StockPurchase } from '@/payload-types'
import { getTrackedProduct, prepareStockMovement, saveStockMovement, withStockTransaction } from './stock-ledger'

const pageSize = 20

export async function saveStockSettings(input: StockSettingsInput) {
  const settings = stockSettingsSchema.parse(input)
  return withStockTransaction(async (req) => {
    const { payload } = req
    const product = await payload.findByID({ collection: 'products', id: settings.productId, req, depth: 0 })
    if (!settings.trackStock && product.stockRevision) throw new Error('Stock tracking is required for products with recorded stock history.')
    const seen = new Set<string>()
    const former = new Map(product.stockUnits?.map((unit) => [unit.key, unit]))
    const units = settings.units.map((unit) => {
      if (seen.has(unit.key)) throw new Error('Each unit can only be configured once.')
      seen.add(unit.key)
      const previous = former.get(unit.key)
      if ((previous && previous.pieces !== unit.pieces) || (unit.key === baseStockUnit && unit.pieces !== 1)) {
        throw new Error('Create another unit to change the number of pieces in an existing pack.')
      }
      const externalCode = unit.externalCode?.toUpperCase() || null
      if (externalCode?.startsWith(generatedCodePrefix)) throw new Error('Use a manufacturer code outside the reserved QP- prefix.')
      return { ...unit, id: previous?.id, externalCode }
    })
    if (!seen.has(baseStockUnit) || [...former.keys()].some((key) => !seen.has(key))) {
      throw new Error('Keep existing units and disable the ones you no longer use.')
    }
    const sellUnit = units.find(({ sell }) => sell)
    if (settings.trackStock && (!sellUnit || !units.some(({ buy }) => buy))) {
      throw new Error('Enable at least one unit for purchases and one for sales.')
    }
    if (settings.trackStock && units.some(({ sell, priceMinor }) => sell && priceMinor === undefined)) {
      throw new Error('Set a price for each sellable unit.')
    }
    const codes = units.flatMap(({ externalCode }) => externalCode ? [externalCode] : [])
    if (new Set(codes).size !== codes.length) throw new Error('A barcode can only identify one unit.')
    const keys = units.filter(({ key }) => key !== baseStockUnit).map(({ key }) => key)
    if (keys.length || codes.length) {
      const { totalDocs } = await payload.count({
        collection: 'products', req, where: {
          id: { not_equals: product.id },
          or: [
            ...(keys.length ? [{ 'stockUnits.key': { in: keys } }] : []),
            ...(codes.length ? [{ 'stockUnits.externalCode': { in: codes } }] : []),
          ],
        },
      })
      if (totalDocs) throw new Error('This barcode is already assigned to another product.')
    }
    return payload.update({
      collection: 'products', id: product.id, req, depth: 0,
      data: {
        trackStock: settings.trackStock, lowStockThreshold: settings.lowStockThreshold ?? null,
        priceMinor: settings.trackStock ? sellUnit!.priceMinor : product.priceMinor,
        unitCostMinor: settings.trackStock ? settings.fallbackUnitCostMinor ?? product.unitCostMinor : product.unitCostMinor,
        stockUnits: units,
      },
    })
  })
}

export async function adjustStockCount(input: StockCountInput) {
  const count = stockCountSchema.parse(input)
  return withStockTransaction(async (req) => {
    const existing = await req.payload.findByID({ collection: 'stock-movements', id: count.id, req, depth: 0, disableErrors: true })
    if (existing) return existing
    const product = await getTrackedProduct(count.productId, req)
    if ((product.stockRevision ?? 0) !== count.expectedRevision) {
      throw new Error('Stock changed since this form opened. Refresh the count and try again.')
    }
    const quantity = count.countedPieces - (product.stockOnHand ?? 0)
    if (!quantity) throw new Error('The counted quantity already matches recorded stock.')
    const unitCost = count.unitCostMinor ?? product.lastStockUnitCostMinor ?? product.unitCostMinor ?? 0
    const movement = await prepareStockMovement(req, product, quantity, new Date().toISOString(),
      { kind: 'count', note: count.note }, checkedStockAmount(Math.max(0, quantity) * unitCost))
    return saveStockMovement(req, movement, count.id)
  })
}

export async function getStockProduct(id: string) {
  const payload = await getPayload({ config })
  return payload.findByID({ collection: 'products', id, depth: 0, disableErrors: true })
}

export async function getStockHistoryPerson(id: string) {
  const payload = await getPayload({ config })
  return payload.findByID({ collection: 'money-people', id, depth: 0, disableErrors: true })
}

export async function getStockPurchases({ person, search, page }: { person?: string; search?: string; page: number }) {
  const payload = await getPayload({ config })
  const filters: Where[] = []
  if (person) filters.push({ supplier: { equals: person } })
  if (search) {
    filters.push({ or: ['number', 'supplierName', 'reference', 'items.productName', 'items.sku'].map((key) => ({ [key]: { like: search } })) })
  }
  return payload.find({ collection: 'stock-purchases', depth: 0, page, limit: pageSize, sort: ['-postedAt', '-id'], where: filters.length ? { and: filters } : undefined })
}

export async function getStockHistory({ product, person, page }: { product?: string; person?: string; page: number }) {
  const payload = await getPayload({ config })
  const filters: Where[] = []
  if (product) filters.push({ product: { equals: product } })
  if (person) filters.push({ person: { equals: person } })
  return payload.find({
    collection: 'stock-movements', depth: 1, page, limit: pageSize, sort: ['-postedAt', '-sequence', '-id'],
    where: filters.length ? { and: filters } : undefined,
    populate: { invoices: { invoiceNumber: true }, products: { nameEnglish: true }, 'stock-purchases': { number: true } },
  })
}

function relationId(value: string | { id: string } | null | undefined) {
  return typeof value === 'string' ? value : value?.id
}

async function getPurchaseBalances(payload: Payload, records: StockPurchase[]) {
  const { docs: accounts } = await payload.find({
    collection: 'money-accounts', depth: 0, pagination: false,
    where: { stockPurchase: { in: records.map(({ id }) => id) } },
  })
  const accountByPurchase = new Map(accounts.map((account) => [relationId(account.stockPurchase), account]))
  const paidByAccount = new Map<string, number>()
  if (accounts.length) {
    const { docs: payments } = await payload.find({
      collection: 'money-payments', depth: 0, pagination: false, select: { account: true, amountMinor: true },
      where: { account: { in: accounts.map(({ id }) => id) }, status: { equals: 'confirmed' } },
    })
    for (const { account, amountMinor } of payments) {
      const id = relationId(account)
      if (id) paidByAccount.set(id, (paidByAccount.get(id) ?? 0) + amountMinor)
    }
  }
  return records.map((record) => {
    const account = accountByPurchase.get(record.id)
    const paid = account ? (paidByAccount.get(account.id) ?? 0) : record.totalMinor
    return { record, account, paid, remaining: record.totalMinor - paid }
  })
}

export async function getStockPurchaseBalances(records: StockPurchase[]) {
  if (!records.length) return []
  return getPurchaseBalances(await getPayload({ config }), records)
}

export async function getStockPurchase(id: string) {
  const payload = await getPayload({ config })
  const record = await payload.findByID({ collection: 'stock-purchases', id, depth: 0, disableErrors: true })
  if (!record) return null
  const [purchase] = await getPurchaseBalances(payload, [record])
  return purchase
}
