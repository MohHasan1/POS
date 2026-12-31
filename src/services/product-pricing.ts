import { findCreditsForInvoices } from './invoice-credit-balances'
import { salesWithCredits } from '@/lib/credit-sales'
import config from '@payload-config'
import { getPayload } from 'payload'

import {
  BuyingPriceHistory, preferredBuyingEstimate, PriceHistory,
  type ProductBuyingEstimates, type PurchasePricePoint, type RecentProductSale, type SellingUnitPrices,
} from '@/lib/product-pricing'
import { purchaseStockCost } from '@/lib/stock-charges'
import { isUnpricedCount } from '@/lib/stock-count-cost'
import type { Product } from '@/payload-types'
import type { StockRequest } from './stock-ledger'

function productId(value: string | Product | null | undefined) {
  return typeof value === 'string' ? value : value?.id
}

async function* productPurchases(ids: string[], req?: StockRequest) {
  const payload = req?.payload ?? await getPayload({ config })
  for (let offset = 0; offset < ids.length; offset += 200) {
    const batch = ids.slice(offset, offset + 200)
    const batchIds = new Set(batch)
    for (let page = 1; ; page++) {
      const result = await payload.find({
        collection: 'stock-purchases', req, depth: 0, limit: 100, page,
        where: { 'items.product': { in: batch } },
        sort: ['-postedAt', '-id'],
        select: {
          number: true, supplierDate: true, postedAt: true,
          items: { product: true, unitKey: true, unitName: true, piecesPerUnit: true, quantity: true,
            unitPriceMinor: true, lineTotalMinor: true, chargeMinor: true, excludedVatMinor: true },
        },
      })
      for (const record of result.docs) {
        yield { ...record, items: record.items.filter((row) => batchIds.has(productId(row.product) ?? '')) }
      }
      if (!result.hasNextPage) break
    }
  }
}

export async function getBuyingPriceHistoryByProduct(products: Product[], req?: StockRequest) {
  const tracked = products.filter(({ trackStock }) => trackStock)
  const histories = new Map(tracked.map(({ id }) => [id, new BuyingPriceHistory()]))
  for await (const { items } of productPurchases([...histories.keys()], req)) {
    for (const row of items) {
      const id = productId(row.product)
      const history = id && histories.get(id)
      if (!history) continue
      const costMinor = purchaseStockCost(row)
      history.add(row.unitKey, row.piecesPerUnit, row.quantity, costMinor)
    }
  }
  const prices = new Map(tracked.map((product) => [product.id, histories.get(product.id)!.prices(product)]))
  await addRecordedStockPrices(tracked, prices, req)
  return { prices, histories }
}

export async function getConfiguredBuyingUnitPrices(products: Product[], req?: StockRequest) {
  return (await getBuyingPriceHistoryByProduct(products, req)).prices
}

async function addRecordedStockPrices(products: Product[], prices: Map<string, ReturnType<BuyingPriceHistory['prices']>>, req?: StockRequest) {
  const missing = products.filter((product) => (product.stockOnHand ?? 0) > 0 &&
    prices.get(product.id)!.some((unit) => !preferredBuyingEstimate(unit)))
  if (!missing.length) return

  const payload = req?.payload ?? await getPayload({ config })
  const stock = new Map(missing.map(({ id }) => [id, new PriceHistory()]))
  const { docs } = await payload.find({
    collection: 'stock-movements', req, depth: 0, pagination: false,
    where: { product: { in: [...stock.keys()] }, remainingPieces: { greater_than: 0 } },
    select: { product: true, remainingPieces: true, remainingCostMinor: true, kind: true,
      costMinor: true, estimatedPieces: true, countCostSource: true },
  })
  for (const lot of docs) {
    if (!isUnpricedCount(lot)) stock.get(productId(lot.product)!)?.add(lot.remainingCostMinor, lot.remainingPieces)
  }
  for (const [id, history] of stock) {
    for (const unit of prices.get(id)!) {
      const rate = history.rate(unit.pieces)
      if (rate) unit.stock = { ...rate, source: 'stock' }
    }
  }
}

export function buyingEstimates(prices: Map<string, ReturnType<BuyingPriceHistory['prices']>>): ProductBuyingEstimates {
  return Object.fromEntries(Array.from(prices, ([id, units]) => [
    id,
    Object.fromEntries(units.flatMap((unit) => {
      const estimate = preferredBuyingEstimate(unit)
      return estimate ? [[unit.key, estimate]] : []
    })),
  ]))
}

export async function getProductBuyingEstimates(products: Product[], req?: StockRequest) {
  return buyingEstimates(await getConfiguredBuyingUnitPrices(products, req))
}

export async function getProductBuyingHistory(product: Product) {
  const history = new BuyingPriceHistory()
  const chart = new Map<string, PurchasePricePoint[]>()
  const purchasedUnits = new Map<string, { key: string; name: string; pieces: number }>()
  if (product.trackStock) {
    for await (const purchase of productPurchases([product.id])) {
      for (const [index, row] of purchase.items.entries()) {
        if (productId(row.product) !== product.id) continue
        const costMinor = purchaseStockCost(row)
        const priceMinor = history.add(row.unitKey, row.piecesPerUnit, row.quantity, costMinor)
        if (!purchasedUnits.has(row.unitKey)) {
          purchasedUnits.set(row.unitKey, { key: row.unitKey, name: row.unitName, pieces: row.piecesPerUnit })
        }
        const points = chart.get(row.unitKey) ?? []
        points.push({
          id: row.id ?? `${purchase.id}:${index}`,
          purchaseId: purchase.id,
          number: purchase.number,
          date: purchase.supplierDate || purchase.postedAt,
          priceMinor,
          quantity: row.quantity,
        })
        points.sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number) || b.id.localeCompare(a.id))
        if (points.length > 30) points.pop()
        chart.set(row.unitKey, points)
      }
    }
  }
  const units = history.prices(product, purchasedUnits.values())
  if (product.trackStock) await addRecordedStockPrices([product], new Map([[product.id, units]]))
  return {
    units,
    chart: Object.fromEntries(Array.from(chart, ([key, points]) => [key, points.reverse()])),
  }
}

export async function getProductSellingHistory(product: Product): Promise<{
  units: SellingUnitPrices[]
  recent: RecentProductSale[]
}> {
  const payload = await getPayload({ config })
  const summaries = new Map<string, {
    name?: string
    piecesPerUnit?: number
    history: PriceHistory
    netMinor: number
    quantityMilliunits: number
  }>()
  const recent: RecentProductSale[] = []
  for (let page = 1; ; page++) {
    const result = await payload.find({
      collection: 'invoices', depth: 0, limit: 100, page,
      sort: ['-issuedAt', '-createdAt', '-id'],
      where: { 'items.product': { equals: product.id } },
      select: {
        invoiceNumber: true, issuedAt: true, totalMinor: true, vatMinor: true,
        items: { product: true, quantityMilliunits: true, netMinor: true, totalMinor: true, stock: { unitKey: true, unitName: true, piecesPerUnit: true } },
      },
    })
    const credits = await findCreditsForInvoices(payload, result.docs.map(({ id }) => id))
    const events = salesWithCredits(result.docs, credits)
    for (const invoice of events) {
      for (const [index, row] of invoice.items.entries()) {
        if (productId(row.product) !== product.id) continue
        const key = row.stock?.unitKey || 'unrecorded'
        const unitName = row.stock?.unitKey ? row.stock.unitName || undefined : undefined
        const piecesPerUnit = row.stock?.piecesPerUnit ?? undefined
        const summary = summaries.get(key) ?? { name: unitName, piecesPerUnit, history: new PriceHistory(1_000), netMinor: 0, quantityMilliunits: 0 }
        if (!invoice.originalInvoiceId) summary.history.add(row.netMinor, row.quantityMilliunits)
        summary.netMinor += row.netMinor
        summary.quantityMilliunits += row.quantityMilliunits
        summaries.set(key, summary)
        recent.push({
          id: `${invoice.id}:${row.id ?? index}`,
          invoiceId: invoice.originalInvoiceId ?? invoice.id,
          creditNoteId: invoice.originalInvoiceId ? invoice.id : undefined,
          invoiceNumber: invoice.invoiceNumber,
          issuedAt: invoice.issuedAt,
          unitName,
          piecesPerUnit,
          quantityMilliunits: row.quantityMilliunits,
          netMinor: row.netMinor,
        })
      }
    }
    recent.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt) || b.id.localeCompare(a.id))
    if (recent.length > 15) recent.length = 15
    if (!result.hasNextPage) break
  }
  return {
    units: Array.from(summaries, ([key, row]) => ({
      key, name: row.name, piecesPerUnit: row.piecesPerUnit, netMinor: row.netMinor,
      quantityMilliunits: row.quantityMilliunits, ...row.history.range()!,
    })),
    recent,
  }
}
