import config from '@payload-config'
import { getPayload, type Payload, type Where } from 'payload'

import {
  baseStockUnit, checkedStockAmount, countHistoryChangeSchema, existingStockBatchSchema, generatedCodePrefix, stockCountFallback,
  stockCountSchema, stockSettingsSchema, stockThresholdSchema, stockUnitDefinitionId,
  type StockThresholdInput,
  type CountHistoryChangeInput, type ExistingStockInput, type ProductStockUnit, type StockCountInput, type StockSettingsInput,
} from '@/lib/stock'
import type { Product, StockPurchase } from '@/payload-types'
import { stockUnitDefinitionIdentity } from '@/lib/stock-unit-definitions'
import { getTrackedProduct, prepareStockMovement, resolveStockUnit, saveStockMovement, withStockTransaction, type StockRequest } from './stock-ledger'
import { stockRateSnapshot } from '@/lib/stock-cost-rate'
import { countValue, resolveCountPrice, countPriceUnits } from '@/lib/stock-count-cost'
import { getPurchaseCharges } from './stock-charges'
import { getDocumentPaymentAmounts } from './money-document-payments'
import { getProductBuyingEstimates } from './product-pricing'
import { fillUnpricedCountStock } from './stock-count-cost'
import { assertCountRequestAvailable } from './stock-count-purge'
import { requireActiveStockUnitDefinition } from './stock-unit-definitions'

const pageSize = 20

function savedUnitRate(minor: number | null | undefined, subminor: number | null | undefined,
  previousMinor?: number | null, previousSubminor?: number | null) {
  if (subminor != null) {
    const rate = stockRateSnapshot(subminor)
    return { amountMinor: rate.amountMinor, amountSubminor: rate.amountSubminor ?? null }
  }
  if (minor !== undefined || subminor === null) return { amountMinor: minor ?? null, amountSubminor: null }
  return { amountMinor: previousMinor ?? null, amountSubminor: previousSubminor ?? null }
}

export async function saveStockSettings(input: StockSettingsInput): Promise<Product> {
  const settings = stockSettingsSchema.parse(input)
  return withStockTransaction(async (req) => {
    const { payload } = req
    const product = await payload.findByID({ collection: 'products', id: settings.productId, req, depth: 0 })
    if (!settings.trackStock && (product.trackStock || product.stockRevision)) {
      throw new Error('Stock tracking cannot be turned off after activation.')
    }
    const seen = new Set<string>()
    const former = new Map(product.stockUnits?.map((unit) => [unit.key, unit]))
    const assignedDefinitions = new Set<string>()
    const legacySizes = new Set<string>()
    for (const { key } of settings.units) {
      const previous = former.get(key)
      if (!previous) continue
      const id = stockUnitDefinitionId(previous.definition)
      if (id) assignedDefinitions.add(id)
      else legacySizes.add(stockUnitDefinitionIdentity(previous.name, previous.pieces))
    }
    const units: ProductStockUnit[] = []
    for (const { definitionId, externalCode: rawCode, ...unit } of settings.units) {
      if (seen.has(unit.key)) throw new Error('Each unit can only be configured once.')
      seen.add(unit.key)
      const previous = former.get(unit.key)
      const previousDefinition = stockUnitDefinitionId(previous?.definition)
      if (previous && definitionId && definitionId !== previousDefinition) {
        throw new Error('Remove the existing unit and add a different unit to change its size.')
      }
      if (!previous && !definitionId && unit.key !== baseStockUnit) throw new Error('Choose a unit from the unit catalog.')
      const selected = previous ? null : await requireActiveStockUnitDefinition(definitionId ?? baseStockUnit, req)
      if (selected) {
        if (assignedDefinitions.has(selected.id) || legacySizes.has(selected.identity)) {
          throw new Error('This product already uses that unit.')
        }
        assignedDefinitions.add(selected.id)
      }
      const { name, pieces } = (previous ?? selected)!
      if (unit.key === baseStockUnit && pieces !== 1) throw new Error('The base unit must contain one piece.')
      const fallback = savedUnitRate(unit.fallbackCostMinor, unit.fallbackCostSubminor,
        previous?.fallbackCostMinor, previous?.fallbackCostSubminor)
      const custom = savedUnitRate(unit.customBuyingPriceMinor, unit.customBuyingPriceSubminor,
        previous?.customBuyingPriceMinor, previous?.customBuyingPriceSubminor)
      const useCustomBuyingPrice = unit.useCustomBuyingPrice ?? previous?.useCustomBuyingPrice ?? false
      if (useCustomBuyingPrice && custom.amountMinor == null) {
        throw new Error('Enter a custom buying price or turn off the override.')
      }
      const externalCode = rawCode?.toUpperCase() || null
      if (externalCode?.startsWith(generatedCodePrefix)) throw new Error('Use a manufacturer code outside the reserved QP- prefix.')
      units.push({ ...unit, id: previous?.id, definition: previousDefinition ?? selected?.id, name, pieces,
        externalCode, fallbackCostMinor: fallback.amountMinor, fallbackCostSubminor: fallback.amountSubminor,
        customBuyingPriceMinor: custom.amountMinor, customBuyingPriceSubminor: custom.amountSubminor, useCustomBuyingPrice })
    }
    const sellUnit = units.find(({ sell }) => sell)
    if (settings.trackStock && (!sellUnit || !units.some(({ buy }) => buy))) {
      throw new Error('Enable at least one unit for purchases and one for sales.')
    }
    if (settings.trackStock && units.some(({ sell, priceMinor }) => sell && priceMinor == null)) {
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
    const updated = await payload.update({
      collection: 'products', id: product.id, req, depth: 0,
      data: {
        trackStock: settings.trackStock, lowStockThreshold: settings.lowStockThreshold ?? null,
        priceMinor: settings.trackStock ? sellUnit?.priceMinor ?? product.priceMinor : product.priceMinor,
        stockUnits: units,
      },
    })
    await fillUnpricedCountStock(req, updated)
    return updated
  })
}

export async function updateStockThreshold(input: StockThresholdInput) {
  const { productId, lowStockThreshold } = stockThresholdSchema.parse(input)
  return withStockTransaction(async (req) => {
    const product = await getTrackedProduct(productId, req)
    if ((product.lowStockThreshold ?? null) === lowStockThreshold) return
    await req.payload.update({
      collection: 'products', id: product.id, req, depth: 0,
      data: { lowStockThreshold },
    })
  })
}

export async function adjustStockCount(input: StockCountInput) {
  const count = stockCountSchema.parse(input)
  return withStockTransaction(async (req) => {
    const existing = await req.payload.findByID({ collection: 'stock-movements', id: count.id, req, depth: 0, disableErrors: true })
    if (existing) return existing
    await assertCountRequestAvailable(req, count.id)
    const product = await getTrackedProduct(count.productId, req)
    if ((product.stockRevision ?? 0) !== count.expectedRevision) {
      throw new Error('Stock changed since this form opened. Refresh the count and try again.')
    }
    const quantity = count.countedPieces - (product.stockOnHand ?? 0)
    if (!quantity) throw new Error('The counted quantity already matches recorded stock.')
    const costUnitKey = count.costUnitKey ?? ((count.unitCostMinor !== undefined || count.unitCostSubminor !== undefined) ? baseStockUnit : countPriceUnits(product).find(({ sell }) => sell)?.key)
    const estimates = quantity > 0 ? await getProductBuyingEstimates([product], req) : {}
    const price = quantity > 0 ? resolveCountPrice(product, estimates[product.id] ?? {},
      costUnitKey, count.unitCostMinor, count.unitCostSubminor) : undefined
    const movement = await prepareStockMovement(req, product, quantity, new Date().toISOString(),
      { kind: 'count', note: count.note, fallback: stockCountFallback(product) },
      checkedStockAmount(countValue(price, Math.max(0, quantity))))
    if (quantity > 0) {
      movement.countCostUnitKey = costUnitKey
      movement.countCostSource = price?.source ?? 'unpriced'
      movement.estimatedPieces = price ? 0 : quantity
    }
    return saveStockMovement(req, movement, count.id)
  })
}

export async function addExistingStock(input: ExistingStockInput) {
  const [movement] = await addExistingStockBatch([input])
  return movement
}

export async function addExistingStockBatch(inputs: ExistingStockInput[]) {
  const rows = existingStockBatchSchema.parse(inputs)
  return withStockTransaction(async (req) => {
    const movements = []
    const postedAt = new Date().toISOString()
    for (const row of rows) movements.push(await addExistingStockRow(req, row, postedAt))
    return movements
  })
}

async function addExistingStockRow(req: StockRequest, input: ExistingStockInput, postedAt: string) {
  const { id, productId, unitKey, quantity, unitCostMinor, unitCostSubminor } = input
  const existing = await req.payload.findByID({ collection: 'stock-movements', id, req, depth: 0, disableErrors: true })
  if (existing) {
    const existingProduct = typeof existing.product === 'string' ? existing.product : existing.product.id
    if (existing.kind !== 'count' || existingProduct !== productId || existing.countCostUnitKey !== unitKey) {
      throw new Error('This restock was already saved with different details.')
    }
    return existing
  }
  await assertCountRequestAvailable(req, id)
  const purchase = await req.payload.findByID({ collection: 'stock-purchases', id, req, depth: 0, disableErrors: true })
  if (purchase) throw new Error('This restock is already recorded as a purchase.')

  const product = await getTrackedProduct(productId, req)
  const unit = resolveStockUnit(product, unitKey, 'buy')
  const pieces = quantity * unit.pieces
  const estimates = await getProductBuyingEstimates([product], req)
  const price = resolveCountPrice(product, estimates[product.id] ?? {}, unit.key, unitCostMinor, unitCostSubminor)
  const movement = await prepareStockMovement(req, product, pieces, postedAt,
    { kind: 'count', note: 'Existing stock added from Quick Restock' }, checkedStockAmount(countValue(price, pieces)))
  movement.countCostUnitKey = unit.key
  movement.countCostSource = price?.source ?? 'unpriced'
  movement.estimatedPieces = price ? 0 : pieces
  return saveStockMovement(req, movement, id)
}

export async function getRestockProducts(ids: string[]) {
  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'products', pagination: false, depth: 0, where: { id: { in: ids } },
  })
  return docs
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

export async function getStockHistory({ product, person, page, deletedCounts = false }: {
  product?: string; person?: string; page: number; deletedCounts?: boolean
}) {
  const payload = await getPayload({ config })
  const filters: Where[] = [{ historyDeletedAt: { exists: deletedCounts } }]
  if (deletedCounts) filters.push({ kind: { equals: 'count' } })
  if (product) filters.push({ product: { equals: product } })
  if (person) filters.push({ person: { equals: person } })
  return payload.find({
    collection: 'stock-movements', depth: 1, page, limit: pageSize, sort: ['-postedAt', '-sequence', '-id'],
    where: filters.length ? { and: filters } : undefined,
    populate: { invoices: { invoiceNumber: true }, 'invoice-credit-notes': { number: true }, products: { nameEnglish: true }, 'stock-purchases': { number: true } },
  })
}

function visibleCountFilter(productId: string): Where {
  return { product: { equals: productId }, kind: { equals: 'count' }, historyDeletedAt: { exists: false } }
}

export async function getVisibleStockCountTotal(productId: string) {
  const payload = await getPayload({ config })
  const { totalDocs } = await payload.count({ collection: 'stock-movements', where: visibleCountFilter(productId) })
  return totalDocs
}

export async function changeCountHistory(input: CountHistoryChangeInput) {
  const { productId, movementId, deleted } = countHistoryChangeSchema.parse(input)
  return withStockTransaction(async (req) => {
    const { payload } = req
    const product = await payload.findByID({ collection: 'products', id: productId, req, depth: 0, disableErrors: true })
    if (!product?.trackStock) throw new Error('Choose a stocked product.')
    if (movementId) {
      const movement = await payload.findByID({ collection: 'stock-movements', id: movementId, req, depth: 0, disableErrors: true })
      if (!movement || movement.kind !== 'count' || relationId(movement.product) !== productId) {
        throw new Error('Choose a count adjustment for this product.')
      }
      if (Boolean(movement.historyDeletedAt) === deleted) return 0
      await payload.update({
        collection: 'stock-movements', id: movementId, req, depth: 0,
        data: { historyDeletedAt: deleted ? new Date().toISOString() : null },
      })
      return 1
    }
    // History visibility is separate from the stock ledger and its lot allocations.
    const result = await payload.update({
      collection: 'stock-movements', req, depth: 0, where: visibleCountFilter(productId),
      data: { historyDeletedAt: new Date().toISOString() },
    })
    if (result.errors.length) throw new Error(result.errors[0].message)
    return result.docs.length
  })
}

function relationId(value: string | { id: string } | null | undefined) {
  return typeof value === 'string' ? value : value?.id
}

export async function getPurchaseBalances(payload: Payload, records: StockPurchase[], req?: StockRequest) {
  const ids = records.map(({ id }) => id)
  const [{ docs: openings }, { docs: additions }] = await Promise.all([
    payload.find({ collection: 'money-accounts', req, depth: 0, pagination: false, where: { stockPurchase: { in: ids } } }),
    payload.find({ collection: 'money-additions', req, depth: 0, pagination: false,
      where: { stockPurchase: { in: ids }, status: { equals: 'confirmed' } } }),
  ])
  const accountIds = [...new Set(additions.map(({ account }) => relationId(account)!).filter((id) => !openings.some((row) => row.id === id)))]
  const linked = accountIds.length ? (await payload.find({
    collection: 'money-accounts', req, depth: 0, pagination: false, where: { id: { in: accountIds } },
  })).docs : []
  const accounts = [...openings, ...linked]
  const accountByPurchase = new Map(openings.map((account) => [relationId(account.stockPurchase), account]))
  for (const addition of additions) {
    const account = accounts.find(({ id }) => id === relationId(addition.account))
    if (account) accountByPurchase.set(relationId(addition.stockPurchase), account)
  }
  const paidByPurchase = new Map<string, number>()
  const { stock } = await getDocumentPaymentAmounts(payload, accounts, req)
  for (const { purchaseId, amountMinor } of stock) {
    paidByPurchase.set(purchaseId, (paidByPurchase.get(purchaseId) ?? 0) + amountMinor)
  }
  return records.map((record) => {
    const account = accountByPurchase.get(record.id)
    const paid = account ? paidByPurchase.get(record.id) ?? 0 : record.totalMinor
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
  const [[purchase], charges] = await Promise.all([
    getPurchaseBalances(payload, [record]), getPurchaseCharges({ payload }, record.id),
  ])
  return { ...purchase, charges }
}

export async function getCheckoutStockPurchase(invoiceId: string) {
  const payload = await getPayload({ config })
  const { docs: [purchase] } = await payload.find({
    collection: 'stock-purchases', depth: 0, limit: 1, pagination: false, select: { number: true },
    where: { checkoutInvoice: { equals: invoiceId } },
  })
  return purchase
}
