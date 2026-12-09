import config from '@payload-config'
import { getPayload, type PayloadRequest } from 'payload'

import { nextInvoiceNumber } from '@/lib/invoice-number'
import { marketDateKey } from '@/lib/calendar'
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
import { stockFallback } from '@/lib/stock'
import { applyInvoiceSubtotal, calculateInvoiceTotals, calculateLine } from '@/lib/vat'
import { encodeZatcaQr } from '@/lib/zatca-qr'
import type { Invoice, Product } from '@/payload-types'

import { getEmployee } from './employees'
import { getActiveCommissionRateMap } from './payroll'
import { activePerson } from './money'
import { prepareStockMovement, resolveStockUnit, saveStockMovement, stockPerson, withStockTransaction, type StockRequest } from './stock-ledger'
import { areShopSettingsComplete, getShopSettings, marketContextFromSettings } from './settings'

export type FinalizeInvoiceOptions = {
  bankPending?: boolean
  cashAccount?: CashAccount
  deductHistoricalStock?: boolean
  unpaid?: boolean
  entrySource?: Invoice['entrySource']
  externalReference?: string
  generateQr?: boolean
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
  req?: Partial<PayloadRequest>,
): Promise<string> {
  const payload = await getPayload({ config })
  const prefix = `INV-${marketDateKey(issuedAt, profile)}-`
  const result = await payload.find({
    collection: 'invoices',
    limit: 1,
    req,
    sort: '-invoiceNumber',
    where: { invoiceNumber: { like: prefix } },
  })
  return nextInvoiceNumber(issuedAt, result.docs[0]?.invoiceNumber, profile)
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
  })

  const unitCostMinor = product ? (product.unitCostMinor ?? 0) : undefined
  const cost =
    unitCostMinor === undefined
      ? undefined
      : {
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
  const postsStock = options.entrySource !== 'paperBackfill' || options.deductHistoricalStock === true
  if (req?.transactionID == null && postsStock && input.items.some((item) => item.productId)) {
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
  if (options.entrySource === 'paperBackfill' && !marketSupports(profile, 'historicalSales')) {
    throw new Error('Historical sales are not available for this market.')
  }
  const expectedType = profile.taxMode === 'none' ? 'sales' : input.invoiceType
  if (profile.taxMode === 'none' && input.invoiceType !== 'sales') {
    throw new Error('Bangladesh uses the Sales Invoice type.')
  }
  if (profile.taxMode === 'saudiVat' && input.invoiceType === 'sales') {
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
    expectedType === 'standard'
      ? {
          ...input.buyer,
          address: input.buyer?.address?.trim() || DEFAULT_INVOICE_ADDRESS,
        }
      : undefined

  if (expectedType === 'standard') {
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
  const postedAt = new Date().toISOString()
  for (const item of input.items) {
    const product = item.productId
      ? await payload.findByID({ collection: 'products', id: item.productId, req, depth: 0 })
      : undefined
    const line = resolveItem(item, product, profile)
    if (product?.trackStock) {
      if (!product.active && options.entrySource !== 'paperBackfill') throw new Error('This stocked product is inactive.')
      if (item.quantityMilliunits % 1_000) throw new Error('Enter a whole quantity for stocked products.')
      const unit = resolveStockUnit(product, item.stockUnitKey, 'sell')
      const quantity = item.quantityMilliunits / 1_000
      const pieces = quantity * unit.pieces
      const movement = postsStock && transaction
        ? await prepareStockMovement(transaction, product, -pieces, postedAt,
          { kind: 'sale', fallback: stockFallback(unit), ...stockPerson(customer) })
        : undefined
      if (postsStock && !movement) throw new Error('Stock changes require a database transaction.')
      if (movement) movements.push(movement)
      const cost = movement?.costMinor ?? (unit.fallbackCostMinor ?? 0) * quantity
      items.push({
        ...line,
        cost: { unitCostMinor: Math.round(cost / quantity), totalCostMinor: cost },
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
  const seller = {
    nameArabic: settings.sellerNameArabic || undefined,
    nameBangla: settings.sellerNameBangla || undefined,
    nameEnglish: settings.sellerNameEnglish,
    vatNumber: settings.vatNumber || undefined,
    address: settings.businessAddress,
    registrations: (settings.registrations || []).map(({ type, value }) => ({ type, value })),
  }
  const qrPayload =
    profile.taxMode === 'saudiVat' && options.generateQr !== false
      ? encodeZatcaQr({
          sellerName: seller.nameArabic!,
          vatNumber: seller.vatNumber!,
          timestamp: toSaudiISOString(issuedAt),
          total: minorToDecimal(totals.totalMinor, profile),
          vatTotal: minorToDecimal(totals.vatMinor, profile),
        })
      : undefined

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const invoiceNumber = await allocateInvoiceNumber(issuedAt, profile, req)
    let invoice: Invoice
    try {
      invoice = await payload.create({
        collection: 'invoices',
        context: { cashInvoiceUnpaid: options.unpaid },
        data: {
          invoiceNumber,
          idempotencyKey: input.idempotencyKey,
          invoiceType: expectedType,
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

export async function getInvoices(search?: string, limit = 100): Promise<Invoice[]> {
  const payload = await getPayload({ config })
  const query = search?.trim()
  const result = await payload.find({
    collection: 'invoices',
    limit,
    sort: '-issuedAt',
    where: query
      ? {
          or: [{ invoiceNumber: { contains: query } }, { externalReference: { contains: query } }],
        }
      : undefined,
  })
  return result.docs
}

export async function getInvoice(id: string): Promise<Invoice | null> {
  const payload = await getPayload({ config })
  try {
    return await payload.findByID({ collection: 'invoices', id })
  } catch {
    return null
  }
}
