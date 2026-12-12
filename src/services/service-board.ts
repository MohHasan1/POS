import config from '@payload-config'
import { salesWithCredits, type CreditSale } from '@/lib/credit-sales'
import { findInvoiceCredits, getCreditOriginals } from './invoice-credit-balances'
import { moneyRelationId } from '@/lib/money-accounts'
import { soldStockQuantity, stockUnits } from '@/lib/stock'
import { getPayload } from 'payload'

import type { ProductSummary } from '@/lib/pos-types'
import type { SaleSettlementInput } from '@/lib/money-types'
import type { InvoicePaymentSummary } from '@/lib/money-types'
import type { ServiceBoardCard, ServiceBoardView } from '@/lib/service-board-types'
import { getPeriodBounds } from '@/lib/calendar'
import { DEFAULT_MARKET, normalizedTranslations, type MarketProfile, type SecondaryLanguage } from '@/lib/market'
import type { Invoice, Product, ServiceBoardSetting } from '@/payload-types'
import { finalizeInvoiceWithSettlement } from './sale-settlement'
import type { CashAccount } from '@/lib/cash'
import { getInvoicePaymentSummaries, getMoneyLedgerSummary } from './money'
import { getMarketContext, getShopSettings, marketContextFromSettings } from './settings'

export type CreateServiceBoardSaleInput = {
  bankPending?: boolean
  cashAccount?: CashAccount
  customerName?: string
  customerPhone?: string
  customerPersonId?: string
  employeeId?: null | string
  idempotencyKey: string
  items: Array<{ productId: string; stockUnitKey?: string; quantityMilliunits: number; unitPriceMinor: number }>
  note?: string
  settlement?: SaleSettlementInput
}

function relationshipId(value: string | Product | null | undefined): string | undefined {
  if (!value) return undefined
  return typeof value === 'string' ? value : value.id
}

function isProduct(value: string | Product | null | undefined): value is Product {
  return Boolean(value) && typeof value !== 'string'
}

function toProductSummary(product: Product): ProductSummary {
  return {
    active: product.active,
    id: product.id,
    nameArabic: product.nameArabic,
    nameBangla: product.nameBangla,
    nameEnglish: product.nameEnglish,
    translations: normalizedTranslations(product.translations, {
      ar: product.nameArabic,
      bn: product.nameBangla,
    }),
    priceIncludesVat: product.priceIncludesVat,
    priceMinor: product.priceMinor,
    sku: product.sku,
    trackStock: product.trackStock,
    stockOnHand: product.stockOnHand,
    stockUnits: product.stockUnits,
    unitCostMinor: product.unitCostMinor,
    vatCategory: product.vatCategory,
  }
}

export async function getServiceBoardSettings(): Promise<ServiceBoardSetting> {
  const payload = await getPayload({ config })
  return payload.findGlobal({ slug: 'service-board-settings', depth: 1 })
}

export async function getServiceBoardColumnProducts(): Promise<ProductSummary[]> {
  const settings = await getServiceBoardSettings()
  const seen = new Set<string>()

  return (settings.columns || []).flatMap(({ product }) => {
    if (!isProduct(product) || !product.active || seen.has(product.id)) return []
    seen.add(product.id)
    return [toProductSummary(product)]
  })
}

async function getColumnIds(): Promise<string[]> {
  const settings = await getServiceBoardSettings()
  const seen = new Set<string>()

  return (settings.columns || []).flatMap(({ product }) => {
    const id = relationshipId(product)
    if (!id || seen.has(id)) return []
    seen.add(id)
    return [id]
  })
}

async function saveColumnIds(productIds: string[]): Promise<void> {
  const payload = await getPayload({ config })
  await payload.updateGlobal({
    slug: 'service-board-settings',
    data: { columns: productIds.map((product) => ({ product })) },
  })
}

export async function addServiceBoardColumn(productId: string): Promise<void> {
  const payload = await getPayload({ config })
  const product = await payload.findByID({ collection: 'products', id: productId })
  if (!product.active) throw new Error('Only active products can be added to Service Board.')

  const ids = await getColumnIds()
  if (ids.includes(productId)) return
  await saveColumnIds([...ids, productId])
}

export async function removeServiceBoardColumn(productId: string): Promise<void> {
  const ids = await getColumnIds()
  await saveColumnIds(ids.filter((id) => id !== productId))
}

export async function moveServiceBoardColumn(
  productId: string,
  direction: 'left' | 'right',
): Promise<void> {
  const ids = await getColumnIds()
  const index = ids.indexOf(productId)
  if (index === -1) throw new Error('Service Board column was not found.')

  const nextIndex = direction === 'left' ? index - 1 : index + 1
  if (nextIndex < 0 || nextIndex >= ids.length) return

  const next = [...ids]
  ;[next[index], next[nextIndex]] = [next[nextIndex], next[index]]
  await saveColumnIds(next)
}

export async function createServiceBoardSale(input: CreateServiceBoardSaleInput): Promise<Invoice> {
  const [visibleProducts, market] = await Promise.all([
    getServiceBoardColumnProducts(),
    getMarketContext(),
  ])
  const products = new Map(visibleProducts.map((product) => [product.id, product]))
  const seen = new Set<string>()
  for (const item of input.items) {
    const product = products.get(item.productId)
    if (!product) throw new Error('One or more selected services are no longer available on Service Board.')
    const unitKey = product.trackStock
      ? item.stockUnitKey ?? stockUnits(product).find(({ sell }) => sell)?.key
      : ''
    const key = item.productId + ':' + (unitKey ?? '')
    if (seen.has(key)) throw new Error('This product and unit is already on the sale. Change its quantity instead.')
    seen.add(key)
  }
  const details = {
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    note: input.note,
  }
  const { invoice } = await finalizeInvoiceWithSettlement(
    {
      customerPersonId: input.customerPersonId,
      employeeId: input.employeeId,
      idempotencyKey: input.idempotencyKey,
      invoiceType: market.profile.taxMode === 'none' ? 'sales' : 'simplified',
      items: input.items,
    },
    {
      bankPending: input.bankPending,
      cashAccount: input.cashAccount,
      salesChannel: 'serviceBoard',
      serviceBoardDetails: Object.values(details).some(Boolean) ? details : undefined,
    },
    input.settlement,
  )
  return invoice
}

function findMatchingProduct(
  item: Invoice['items'][number],
  products: ProductSummary[],
  productsById: Map<string, ProductSummary>,
): ProductSummary | undefined {
  const productId = relationshipId(item.product)
  if (productId) return productsById.get(productId)

  return products.find(
    (product) =>
      product.nameEnglish === item.descriptionEnglish &&
      (!product.nameArabic || product.nameArabic === item.descriptionArabic),
  )
}

export function buildServiceBoardView(
  products: ProductSummary[],
  invoices: CreditSale<Invoice>[],
  market: MarketProfile = DEFAULT_MARKET,
  secondaryLanguage: SecondaryLanguage = market.defaultSecondaryLanguage,
  paymentSummaries = new Map<string, InvoicePaymentSummary>(),
  cashMetrics: { moneyReceivedMinor: number; moneyToReceiveMinor: number; refundsPaidMinor?: number } =
    { moneyReceivedMinor: 0, moneyToReceiveMinor: 0 },
  replacements = new Map<string, string>(),
): ServiceBoardView {
  const productsById = new Map(products.map((product) => [product.id, product]))
  const cardsByProduct = new Map<string, ServiceBoardCard[]>(
    products.map((product) => [product.id, []]),
  )
  const popularity = new Map<string, { quantityMilliunits: number; revenueMinor: number }>()
  const visits = new Set<string>()
  let visibleServiceRevenueMinor = 0

  for (const invoice of invoices) {
    const payment = paymentSummaries.get(invoice.id) || {
      paidMinor: invoice.totalMinor,
      remainingMinor: 0,
      status: 'paid' as const,
    }
    for (const item of invoice.items) {
      const product = findMatchingProduct(item, products, productsById)
      if (!product) continue

      cardsByProduct.get(product.id)!.push({
        customerName: invoice.serviceBoardDetails?.customerName || invoice.customerSnapshotName || invoice.buyer?.name || undefined,
        customerPhone: invoice.serviceBoardDetails?.customerPhone || undefined,
        employeeName: invoice.employeeSnapshot?.name || undefined,
        entrySource: invoice.entrySource,
        externalReference: invoice.originalInvoiceId ? undefined : invoice.externalReference || undefined,
        invoiceId: invoice.originalInvoiceId ?? invoice.id,
        creditNoteId: invoice.originalInvoiceId ? invoice.id : undefined,
        invoiceNumber: invoice.invoiceNumber,
        issuedAt: invoice.issuedAt,
        issuedAtPrecision: invoice.issuedAtPrecision,
        note: invoice.serviceBoardDetails?.note || undefined,
        paidMinor: payment.paidMinor,
        paymentStatus: payment.status,
        productId: product.id,
        quantityMilliunits: item.quantityMilliunits,
        stockUnitName: item.stock?.unitName || undefined,
        remainingMinor: payment.remainingMinor,
        totalMinor: item.totalMinor,
        unitPriceMinor: item.unitPriceMinor,
      })
      if (!invoice.originalInvoiceId) {
        let visit = invoice.id
        while (replacements.has(visit)) visit = replacements.get(visit)!
        visits.add(visit)
      }
      visibleServiceRevenueMinor += item.totalMinor
      const current = popularity.get(product.id) || {
        quantityMilliunits: 0,
        revenueMinor: 0,
      }
      current.quantityMilliunits += soldStockQuantity(item)
      current.revenueMinor += item.totalMinor
      popularity.set(product.id, current)
    }
  }

  const popularProduct = [...products]
    .filter((product) => (popularity.get(product.id)?.quantityMilliunits ?? 0) > 0)
    .sort((a, b) => {
      const aMetric = popularity.get(a.id)!
      const bMetric = popularity.get(b.id)!
      return (
        bMetric.quantityMilliunits - aMetric.quantityMilliunits ||
        bMetric.revenueMinor - aMetric.revenueMinor ||
        a.nameEnglish.localeCompare(b.nameEnglish)
      )
    })[0]

  const creditsMinor = invoices.reduce((sum, invoice) => invoice.originalInvoiceId ? sum - invoice.totalMinor : sum, 0)
  return {
    columns: products.map((product) => {
      const metric = popularity.get(product.id)
      return {
        cards: cardsByProduct.get(product.id)!,
        product,
        summary: {
          todayQuantityMilliunits: metric?.quantityMilliunits || 0,
          todayRevenueMinor: metric?.revenueMinor || 0,
        },
      }
    }),
    market,
    secondaryLanguage,
    summary: {
      allSalesTodayMinor: invoices.reduce((total, invoice) => total + invoice.totalMinor, 0),
      distinctVisits: visits.size,
      ...(creditsMinor > 0 && { creditsMinor }),
      ...(cashMetrics.refundsPaidMinor && { refundsPaidMinor: cashMetrics.refundsPaidMinor }),
      mostPopularService: popularProduct
        ? {
            nameArabic: popularProduct.nameArabic || undefined,
            nameBangla: popularProduct.nameBangla || undefined,
            nameEnglish: popularProduct.nameEnglish,
            productId: popularProduct.id,
            quantityMilliunits: popularity.get(popularProduct.id)!.quantityMilliunits,
          }
        : undefined,
      moneyReceivedMinor: cashMetrics.moneyReceivedMinor,
      moneyToReceiveMinor: cashMetrics.moneyToReceiveMinor,
      visibleServiceRevenueMinor,
    },
  }
}

export async function getServiceBoardView(now = new Date()): Promise<ServiceBoardView> {
  const payload = await getPayload({ config })
  const settings = await getShopSettings()
  const market = marketContextFromSettings(settings)
  const { nextDayStart, todayStart } = getPeriodBounds(market.profile, now)
  const [products, result, notes] = await Promise.all([
    getServiceBoardColumnProducts(),
    payload.find({
      collection: 'invoices',
      depth: 0,
      pagination: false,
      sort: '-issuedAt',
      where: {
        and: [
          { issuedAt: { greater_than_equal: todayStart.toISOString() } },
          { issuedAt: { less_than: nextDayStart.toISOString() } },
        ],
      },
    }),
    findInvoiceCredits(payload, { issuedAt: { greater_than_equal: todayStart.toISOString(), less_than: nextDayStart.toISOString() } }),
  ])

  const [paymentSummaries, receipts, originals, refunds] = await Promise.all([
    getInvoicePaymentSummaries(result.docs),
    getMoneyLedgerSummary('owedToUs', { start: todayStart.toISOString(), end: nextDayStart.toISOString() }),
    getCreditOriginals(payload, notes),
    payload.find({ collection: 'invoice-refunds', depth: 0, pagination: false,
      where: { paidAt: { greater_than_equal: todayStart.toISOString(), less_than: nextDayStart.toISOString() } } }),
  ])
  const credits = salesWithCredits(originals, notes).filter(({ originalInvoiceId }) => originalInvoiceId)
  const replacements = new Map(notes.flatMap(({ invoice, replacement }) => replacement
    ? [[moneyRelationId(replacement)!, moneyRelationId(invoice)!] as const] : []))
  return buildServiceBoardView(
    products,
    [...result.docs, ...credits].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
    market.profile,
    market.secondaryLanguage,
    paymentSummaries,
    { moneyReceivedMinor: receipts.paidMinor, moneyToReceiveMinor: receipts.invoiceRemainingMinor,
      refundsPaidMinor: refunds.docs.reduce((sum, refund) => sum + refund.amountMinor, 0) },
    replacements,
  )
}
