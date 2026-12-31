import { saleBuyingCost } from '@/lib/checkout-cost'
import config from '@payload-config'
import { getPayload, type PayloadRequest, type Where } from 'payload'

import { invoiceNumberPrefix, invoiceSequence, nextInvoiceNumber, type InvoiceSeries } from '@/lib/invoice-number'
import type { InvoiceDateBounds, InvoiceHistorySort } from '@/lib/invoice-history'
import type { CashAccount } from '@/lib/cash'
import {
  localizedName,
  marketSupports,
  normalizedTranslations,
  type MarketProfile,
} from '@/lib/market'
import { minorToDecimal } from '@/lib/money'
import { DEFAULT_INVOICE_ADDRESS, type FinalizeInvoiceInput } from '@/lib/pos-types'
import { toSaudiISOString } from '@/lib/saudi-time'
import { checkedStockAmount, stockFallback } from '@/lib/stock'
import { applyInvoiceSubtotal, calculateInvoiceTotals, calculateLine } from '@/lib/vat'
import { encodeZatcaQr } from '@/lib/zatca-qr'
import type { Invoice, Product } from '@/payload-types'

import { getEmployee } from './employees'
import { getProductBuyingEstimates } from './product-pricing'
import { getActiveCommissionRateMap } from './payroll'
import { activePerson } from './money'
import { prepareStockMovement, resolveStockUnit, saveStockMovement, stockPerson, withStockTransaction, type StockRequest } from './stock-ledger'
import { areShopSettingsComplete, getShopSettings, marketContextFromSettings } from './settings'

export type FinalizeInvoiceOptions = {
  bankPending?: boolean
  cashAccount?: CashAccount
  requirePaymentAccount?: boolean
  deductHistoricalStock?: boolean
  unpaid?: boolean
  entrySource?: Invoice['entrySource']
  preferredPurchaseId?: string
  externalReference?: string
  issuedAt?: Date
  issuedAtPrecision?: Invoice['issuedAtPrecision']
  salesChannel?: Invoice['salesChannel']
  serviceBoardDetails?: {
    customerName?: string
    customerPhone?: string
    note?: string
  }
}

async function findByExternalReference(
  reference: string,
  req?: Partial<PayloadRequest>,
): Promise<Invoice | null> {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'invoices',
    limit: 1,
    req,
    where: { externalReference: { equals: reference } },
  })
  return result.docs[0] || null
}

export async function findByIdempotencyKey(
  key: string,
  req?: Partial<PayloadRequest>,
): Promise<Invoice | null> {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'invoices',
    limit: 1,
    req,
    where: { idempotencyKey: { equals: key } },
  })
  return result.docs[0] || null
}

async function allocateInvoiceNumber(
  issuedAt: Date,
  profile: MarketProfile,
  series: InvoiceSeries,
  req?: Partial<PayloadRequest>,
): Promise<string> {
  const payload = await getPayload({ config })
  const prefix = invoiceNumberPrefix(issuedAt, profile, series)
  const current = await payload.find({
    collection: 'invoices', depth: 0, limit: 1, req, select: { invoiceNumber: true },
    sort: '-invoiceNumber', where: { invoiceNumber: { like: prefix } },
  })
  if (series === 'PAST') return nextInvoiceNumber(issuedAt, current.docs[0]?.invoiceNumber, profile, series)

  const previous = await payload.find({
    collection: 'invoices', depth: 0, limit: 1, req, select: { previousNumbers: true },
    sort: '-previousNumbers.number', where: { 'previousNumbers.number': { like: prefix } },
  })
  const numbers = [current.docs[0]?.invoiceNumber, ...(previous.docs[0]?.previousNumbers ?? []).map(({ number }) => number)]
  const last = numbers.reduce((max, number) => Math.max(max, invoiceSequence(prefix, number)), 0)
  return nextInvoiceNumber(issuedAt, `${prefix}${last}`, profile, series)
}

function isUniqueConstraintError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /duplicate|unique|constraint/i.test(message)
}

function resolveItem(
  item: FinalizeInvoiceInput['items'][number], product: Product | undefined,
  profile: MarketProfile,
) {
  const descriptionEnglish = product?.nameEnglish || item.descriptionEnglish?.trim()
  if (!descriptionEnglish) throw new Error('Every invoice item requires an English description.')
  const translations = normalizedTranslations(product?.translations || item.translations, {
    ar: product?.nameArabic || item.descriptionArabic,
    bn: product?.nameBangla || item.descriptionBangla,
  })
  const descriptionArabic = localizedName(translations, 'ar') || descriptionEnglish
  const descriptionBangla = localizedName(translations, 'bn')

  const vatCategory =
    profile.taxMode === 'none' ? 'exempt' : product?.vatCategory || item.vatCategory
  const priceIncludesVat =
    profile.taxMode === 'none' ? false : (product?.priceIncludesVat ?? item.priceIncludesVat)
  if (!vatCategory || priceIncludesVat === undefined) {
    throw new Error('Every invoice item requires a VAT category and pricing mode.')
  }

  const calculated = calculateLine({
    priceIncludesVat,
    quantityMilliunits: item.quantityMilliunits,
    unitPriceMinor: item.unitPriceMinor,
    vatCategory,
  }, item.lineSubtotalMinor)

  const unitCostMinor = product ? (product.unitCostMinor ?? 0) : undefined
  const cost =
    unitCostMinor === undefined
      ? undefined
      : {
          source: 'configured' as const,
          unitCostMinor,
          totalCostMinor: Math.round((unitCostMinor * item.quantityMilliunits) / 1_000),
        }

  return {
    product: product?.id,
    descriptionEnglish,
    descriptionBangla,
    descriptionArabic,
    translations,
    ...calculated,
    cost,
  }
}

export async function finalizeInvoice(
  input: FinalizeInvoiceInput,
  options: FinalizeInvoiceOptions = {},
  req?: Partial<PayloadRequest>,
): Promise<Invoice> {
  const historical = options.entrySource === 'paperBackfill'
  const postsStock = !historical || options.deductHistoricalStock === true
  const writesStock = postsStock && input.items.some((item) => item.productId)
  const writesPastReceipt = historical && options.cashAccount && !options.unpaid
  if (req?.transactionID == null && (writesStock || writesPastReceipt)) {
    return withStockTransaction((transaction) => finalizeInvoice(input, options, transaction))
  }
  const existing = await findByIdempotencyKey(input.idempotencyKey, req)
  if (existing) return existing

  const externalReference = options.externalReference?.trim()
  if (externalReference && (await findByExternalReference(externalReference, req))) {
    throw new Error('This paper reference has already been recorded.')
  }

  const settings = await getShopSettings(req)
  if (!areShopSettingsComplete(settings)) {
    throw new Error('Complete the business information before finalizing an invoice.')
  }
  const market = marketContextFromSettings(settings)
  const { profile, secondaryLanguage } = market
  if (historical && !marketSupports(profile, 'historicalSales')) {
    throw new Error('Historical sales are not available for this market.')
  }
  const { invoiceType } = input
  if (profile.taxMode === 'none' && input.invoiceType !== 'sales') {
    throw new Error('Bangladesh uses the Sales Invoice type.')
  }
  if (historical && invoiceType !== 'sales') {
    throw new Error('Record past sales as internal sales records.')
  }
  if (!historical && profile.taxMode === 'saudiVat' && invoiceType === 'sales') {
    throw new Error('Choose a Saudi simplified or standard tax invoice.')
  }

  const employee = input.employeeId ? await getEmployee(input.employeeId) : null
  if (input.employeeId && !employee?.active) {
    throw new Error('The selected employee is missing or inactive.')
  }
  const commissionRates =
    employee?.compensationType === 'commission'
      ? await getActiveCommissionRateMap(employee.id)
      : new Map<string, number>()

  const buyer =
    invoiceType === 'standard'
      ? {
          ...input.buyer,
          address: input.buyer?.address?.trim() || DEFAULT_INVOICE_ADDRESS,
        }
      : undefined

  if (invoiceType === 'standard') {
    if (!buyer?.name?.trim()) {
      throw new Error('Standard invoices require the buyer name.')
    }
    if (buyer.vatNumber?.trim() && !/^3\d{13}3$/.test(buyer.vatNumber.trim())) {
      throw new Error('Enter a valid 15-digit Saudi buyer VAT number.')
    }
  }

  const issuedAt = options.issuedAt ? new Date(options.issuedAt) : new Date()
  if (Number.isNaN(issuedAt.getTime())) throw new Error('Enter a valid sale date.')
  issuedAt.setMilliseconds(0)
  const payload = req?.payload ?? await getPayload({ config })
  const transaction = req?.transactionID == null ? undefined : { payload, transactionID: req.transactionID } satisfies StockRequest
  const customer = input.customerPersonId ? await activePerson(input.customerPersonId, req) : undefined
  const items: Invoice['items'] = []
  const movements: Awaited<ReturnType<typeof prepareStockMovement>>[] = []
  const preferredPurchase = options.preferredPurchaseId ? { id: options.preferredPurchaseId, usedPiecesByLot: new Map<string, number>() } : undefined
  const postedAt = new Date().toISOString()
  const productIds = [...new Set(input.items.flatMap(({ productId }) => productId ? [productId] : []))]
  const products = productIds.length ? (await payload.find({
    collection: 'products', req, depth: 0, pagination: false, where: { id: { in: productIds } },
  })).docs : []
  const byId = new Map(products.map((product) => [product.id, product]))
  const prices = await getProductBuyingEstimates(products, transaction)
  for (const item of input.items) {
    const product = item.productId ? byId.get(item.productId) : undefined
    if (item.productId && !product) throw new Error('A product in this sale could not be found.')
    const line = resolveItem(item, product, profile)
    if (product?.trackStock) {
      if (!product.active && !historical) throw new Error('This stocked product is inactive.')
      if (item.quantityMilliunits % 1_000) throw new Error('Enter a whole quantity for stocked products.')
      const unit = resolveStockUnit(product, item.stockUnitKey, 'sell')
      const quantity = item.quantityMilliunits / 1_000
      const pieces = quantity * unit.pieces
      const rate = prices[product.id]?.[unit.key]
      const purchase = { pieces: 0, costMinor: 0, unpriced: false }
      const movement = postsStock && transaction
        ? await prepareStockMovement(transaction, product, -pieces, postedAt,
          { kind: 'sale', fallback: stockFallback(unit), preferredPurchase, saleConsumption: purchase, ...stockPerson(customer) })
        : undefined
      if (postsStock && !movement) throw new Error('Stock changes require a database transaction.')
      if (movement) {
        movements.push(movement)
        product.stockOnHand = movement.balancePieces
        product.stockRevision = movement.sequence
      }
      const stockCost = movement && !purchase.unpriced ? { amountMinor: movement.costMinor, source: 'stock' as const } : undefined
      const cost = saleBuyingCost(movement && purchase.unpriced && rate?.source === 'stock' ? undefined : rate,
        pieces, unit.pieces, stockCost, purchase)
      items.push({
        ...line,
        cost: {
          source: cost?.source ?? 'missing',
          stockCostMinor: movement?.costMinor,
          ...(cost && { unitCostMinor: Math.round(cost.amountMinor / quantity), totalCostMinor: checkedStockAmount(cost.amountMinor) }),
        },
        stock: { unitKey: unit.key, unitName: unit.name, piecesPerUnit: unit.pieces, pieces, posted: postsStock, estimated: Boolean(movement?.estimatedPieces) },
      })
    } else {
      items.push(line)
    }
  }
  const finalizedItems = applyInvoiceSubtotal(items, input.adjustedSubtotalMinor).map((item) => {
    const rateBps = typeof item.product === 'string' ? commissionRates.get(item.product) : undefined
    if (rateBps === undefined) return item
    const basisMinor = item.netMinor
    return { ...item, commission: { rateBps, basisMinor, amountMinor: Math.round((basisMinor * rateBps) / 10_000) } }
  })
  const totals = calculateInvoiceTotals(finalizedItems)
  if (options.requirePaymentAccount && !options.unpaid && totals.totalMinor > 0 && !options.cashAccount) {
    throw new Error('Select Cash or Bank to record this sale.')
  }
  const seller = {
    nameArabic: settings.sellerNameArabic || undefined,
    nameBangla: settings.sellerNameBangla || undefined,
    nameEnglish: settings.sellerNameEnglish,
    vatNumber: settings.vatNumber || undefined,
    address: settings.businessAddress,
    registrations: (settings.registrations || []).map(({ type, value }) => ({ type, value })),
  }
  const qrPayload =
    profile.taxMode === 'saudiVat' && !historical
      ? encodeZatcaQr({
          sellerName: seller.nameArabic!,
          vatNumber: seller.vatNumber!,
          timestamp: toSaudiISOString(issuedAt),
          total: minorToDecimal(totals.totalMinor, profile),
          vatTotal: minorToDecimal(totals.vatMinor, profile),
        })
      : undefined

  const series = historical && profile.taxMode === 'saudiVat' ? 'PAST' : 'INV'
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const invoiceNumber = await allocateInvoiceNumber(issuedAt, profile, series, req)
    let invoice: Invoice
    try {
      invoice = await payload.create({
        collection: 'invoices',
        context: { cashInvoiceUnpaid: options.unpaid },
        data: {
          invoiceNumber,
          idempotencyKey: input.idempotencyKey,
          invoiceType,
          countryCode: profile.countryCode,
          currencyCode: profile.currencyCode,
          currencyMinorUnitDigits: profile.minorUnitDigits,
          timeZone: profile.timeZone,
          taxMode: profile.taxMode,
          documentLanguage: profile.documentLanguage,
          secondaryLanguage,
          salesChannel: options.salesChannel || 'checkout',
          entrySource: options.entrySource || 'live',
          externalReference,
          issuedAtPrecision: options.issuedAtPrecision || 'exact',
          issuedAt: issuedAt.toISOString(),
          cashAccount: options.unpaid ? null : options.cashAccount,
          bankPending: !options.unpaid && options.cashAccount === 'bank' && options.bankPending === true,
          employee: employee?.id,
          customerPerson: customer?.id,
          customerSnapshotName: customer?.name,
          employeeSnapshot: employee ? { name: employee.name } : undefined,
          seller,
          buyer,
          serviceBoardDetails: options.serviceBoardDetails,
          items: finalizedItems,
          ...totals,
          qrPayload,
        },
        req,
      })
    } catch (error) {
      const duplicate = await findByIdempotencyKey(input.idempotencyKey, req)
      if (duplicate && !movements.length) return duplicate
      if (externalReference && (await findByExternalReference(externalReference, req))) {
        throw new Error('This paper reference has already been recorded.')
      }
      if (!isUniqueConstraintError(error) || attempt === 4) throw error
      continue
    }
    if (transaction) {
      for (const movement of movements) await saveStockMovement(transaction, { ...movement, invoice: invoice.id })
    }
    return invoice
  }

  throw new Error('Unable to allocate a unique invoice number.')
}

type InvoiceOrder = Pick<Invoice, 'invoiceNumber' | 'issuedAt' | 'createdAt' | 'id'>
const invoiceOrder: Record<InvoiceHistorySort, (keyof InvoiceOrder)[]> = {
  number: ['invoiceNumber'],
  date: ['issuedAt', 'createdAt', 'id'],
}

function descendingInvoiceOrder(sort: InvoiceHistorySort) {
  return invoiceOrder[sort].map((field) => `-${field}`)
}

function invoiceSearchFilter(search?: string, dates?: InvoiceDateBounds): Where | undefined {
  const query = search?.trim()
  if (!query && !dates) return
  return {
    ...(query && { or: [
      { invoiceNumber: { contains: query } },
      { externalReference: { contains: query } },
    ] }),
    ...(dates && { issuedAt: { greater_than_equal: dates.start, less_than: dates.end } }),
  }
}

export async function getInvoices(search?: string, limit = 100): Promise<Invoice[]> {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'invoices',
    limit,
    sort: descendingInvoiceOrder('date'),
    where: invoiceSearchFilter(search),
  })
  return result.docs
}

export async function getInvoiceHistory(search: string, page: number, dates?: InvoiceDateBounds, sort: InvoiceHistorySort = 'number') {
  const payload = await getPayload({ config })
  const where = invoiceSearchFilter(search, dates)
  const limit = 30
  const findPage = (requestedPage: number) => payload.find({
    collection: 'invoices',
    depth: 0,
    page: requestedPage,
    limit,
    sort: descendingInvoiceOrder(sort),
    where,
    select: {
      invoiceNumber: true, externalReference: true, issuedAt: true, issuedAtPrecision: true, createdAt: true,
      invoiceType: true, entrySource: true, employeeSnapshot: true, totalMinor: true,
      vatMinor: true, bankPending: true, countryCode: true, currencyCode: true,
      currencyMinorUnitDigits: true, timeZone: true, taxMode: true,
    },
  })
  const result = await findPage(page)
  if (page === 1 || result.docs.length) return result
  // An out-of-range page can return zero total pages even when earlier pages have results.
  const { totalDocs } = await payload.count({ collection: 'invoices', where })
  return findPage(Math.max(1, Math.ceil(totalDocs / limit)))
}

export async function getAdjacentInvoiceIds(
  invoice: InvoiceOrder, search?: string, dates?: InvoiceDateBounds, sort: InvoiceHistorySort = 'number',
) {
  const payload = await getPayload({ config })
  const searchFilter = invoiceSearchFilter(search, dates)
  const { issuedAt, createdAt, id } = invoice

  async function findAdjacent(operator: 'less_than' | 'greater_than', order: string[]) {
    const adjacent: Where = sort === 'number' ? { invoiceNumber: { [operator]: invoice.invoiceNumber } } : {
      or: [
        { issuedAt: { [operator]: issuedAt } },
        { and: [{ issuedAt: { equals: issuedAt } }, { createdAt: { [operator]: createdAt } }] },
        { and: [{ issuedAt: { equals: issuedAt } }, { createdAt: { equals: createdAt } }, { id: { [operator]: id } }] },
      ],
    }
    const result = await payload.find({
      collection: 'invoices',
      depth: 0,
      limit: 1,
      pagination: false,
      select: { id: true },
      sort: order,
      where: searchFilter ? { and: [adjacent, searchFilter] } : adjacent,
    })
    return result.docs[0]?.id ?? null
  }

  const [older, newer] = await Promise.all([
    findAdjacent('less_than', descendingInvoiceOrder(sort)),
    findAdjacent('greater_than', invoiceOrder[sort]),
  ])
  return { older, newer }
}

export async function getInvoice(id: string): Promise<Invoice | null> {
  const payload = await getPayload({ config })
  try {
    return await payload.findByID({ collection: 'invoices', id })
  } catch {
    return null
  }
}
