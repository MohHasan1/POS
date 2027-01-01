import type { Invoice, Product } from '@/payload-types'
import { z } from 'zod'

import { stockCostRateScale } from './stock-cost-rate'
import { pieceDefinition, stockUnitDefinitionIdSchema } from './stock-unit-definitions'

export const baseStockUnit = pieceDefinition.id
export const generatedCodePrefix = 'QP-'
export const maxStockAmount = 99_999_999_999
export const stockCostRateSchema = z.int().min(0).max(maxStockAmount * stockCostRateScale)
export const maxStockPieces = 1_000_000_000
const maxPurchaseQuantity = 100_000
export const stockLevels = ['allStock', 'inStock', 'low', 'zero', 'negative'] as const
export type StockLevel = (typeof stockLevels)[number]

export const stockUnitKeySchema = z.union([z.literal(baseStockUnit), z.uuid()])
const optionalText = (length: number) => z.string().trim().max(length).optional()
const lowStockThresholdSchema = z.int().min(0).max(maxStockPieces)

export const stockThresholdSchema = z.object({
  productId: z.uuid(),
  lowStockThreshold: lowStockThresholdSchema.nullable(),
})

export const sellingLimits = {
  minSellingPriceMinor: z.int().min(0).max(100_000_000).nullable().optional(),
  maxSellingPriceMinor: z.int().min(0).max(100_000_000).nullable().optional(),
}

export function validSellingLimits({ minSellingPriceMinor, maxSellingPriceMinor }: z.infer<z.ZodObject<typeof sellingLimits>>) {
  return minSellingPriceMinor == null || maxSellingPriceMinor == null || minSellingPriceMinor <= maxSellingPriceMinor
}

const limitsError = 'Minimum selling price cannot exceed maximum selling price.'

export const stockSettingsSchema = z.object({
  productId: z.uuid(),
  trackStock: z.boolean(),
  servicePrices: z.object({
    priceMinor: z.int().min(0).max(100_000_000),
    unitCostMinor: z.int().min(0).max(100_000_000),
    ...sellingLimits,
  }).refine(validSellingLimits, limitsError).optional(),
  lowStockThreshold: lowStockThresholdSchema.optional(),
  units: z.array(z.object({
    key: stockUnitKeySchema,
    definitionId: stockUnitDefinitionIdSchema.optional(),
    buy: z.boolean(),
    sell: z.boolean(),
    priceMinor: z.int().min(0).max(100_000_000).optional(),
    ...sellingLimits,
    fallbackCostMinor: z.int().min(0).max(maxStockAmount).nullable().optional(),
    fallbackCostSubminor: stockCostRateSchema.nullable().optional(),
    useFallbackCost: z.boolean().optional(),
    externalCode: optionalText(80),
  }).refine(validSellingLimits, limitsError)).max(30),
}).refine(({ trackStock, units, servicePrices }) => units.length > 0 || (!trackStock && servicePrices !== undefined),
  'Choose at least one stock unit.')

const paymentAccount = z.enum(['cash', 'bank'])
const stockUnitQuantity = z.object({
  productId: z.uuid(),
  unitKey: stockUnitKeySchema,
  quantity: z.int().min(1).max(maxPurchaseQuantity),
})
const purchaseLine = stockUnitQuantity.extend({
  excludedVatMinor: z.int().min(0).max(maxStockAmount).optional(),
})
const purchaseMoneySchema = z.int().min(0).max(maxStockAmount)
export const stockChargeSchema = z.object({
  id: z.uuid(),
  productId: z.uuid().optional(),
  description: z.string().trim().min(1).max(160),
  amountMinor: z.int().positive().max(maxStockAmount),
  method: z.enum(['cash', 'bank', 'unpaid']),
  paidOn: z.iso.date().optional(),
  registerMinor: z.int().nonnegative().optional(),
  countInMoneyOut: z.boolean().optional(),
}).refine((entry) => entry.method === 'unpaid' ? !entry.paidOn : !!entry.paidOn, 'Choose a payment date for each paid charge.')

export type StockChargeInput = z.input<typeof stockChargeSchema>
export const maxStockCharges = 100

export const stockPurchaseSchema = z.object({
  id: z.uuid(),
  supplierId: z.uuid().optional(),
  supplierRecordId: z.uuid().optional(),
  registerMinor: z.int().nonnegative().optional(),
  countInMoneyOut: z.boolean().optional(),
  charges: z.array(stockChargeSchema).max(maxStockCharges).optional(),
  supplierDate: z.iso.date().optional(),
  dueDate: z.iso.date().optional(),
  reference: optionalText(120),
  note: optionalText(500),
  items: z.array(purchaseLine.extend({ unitPriceMinor: purchaseMoneySchema })).min(1).max(100),
  paymentMode: z.enum(['paid', 'partial', 'later']),
  paidMinor: z.int().min(0).max(maxStockAmount).optional(),
  paymentAccount: paymentAccount.optional(),
  bankName: optionalText(120),
  transactionReference: optionalText(120),
})

export const checkoutPurchaseSchema = stockPurchaseSchema.extend({
  items: z.array(purchaseLine.extend({ lineTotalMinor: purchaseMoneySchema })).min(1).max(100),
}).refine(({ items }) => items.every(({ lineTotalMinor, excludedVatMinor }) => (excludedVatMinor ?? 0) <= lineTotalMinor),
  'Purchase VAT cannot be greater than the line total.')

export const purchaseCorrectionSchema = stockPurchaseSchema.pick({
  supplierId: true, supplierRecordId: true, supplierDate: true, reference: true, note: true,
  charges: true, countInMoneyOut: true, registerMinor: true,
}).extend({
  purchaseId: z.uuid(),
  requestId: z.uuid(),
  expectedUpdatedAt: z.iso.datetime(),
  items: z.array(purchaseLine.extend({
    id: z.string().min(1).optional(),
    unitPriceMinor: purchaseMoneySchema,
    lineTotalMinor: purchaseMoneySchema.optional(),
  })).min(1).max(100),
  confirmDirectPayment: z.boolean().optional(),
})

export type PurchaseCorrectionInput = z.input<typeof purchaseCorrectionSchema>

export const stockCountSchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  countedPieces: z.int().min(0).max(maxStockPieces),
  expectedRevision: z.int().min(0),
  unitCostMinor: z.int().min(0).max(maxStockAmount).optional(),
  unitCostSubminor: stockCostRateSchema.optional(),
  costUnitKey: stockUnitKeySchema.optional(),
  note: z.string().trim().min(1).max(500),
})

export const existingStockSchema = stockUnitQuantity.extend({
  id: z.uuid(),
  unitCostMinor: purchaseMoneySchema.optional(),
  unitCostSubminor: stockCostRateSchema.optional(),
})

export const existingStockBatchSchema = z.array(existingStockSchema).min(1).max(100)
  .refine((rows) => new Set(rows.map(({ productId }) => productId)).size === rows.length &&
    new Set(rows.map(({ id }) => id)).size === rows.length, 'Include each product only once.')

export const countHistoryChangeSchema = z.object({
  productId: z.uuid(),
  movementId: z.uuid().optional(),
  deleted: z.boolean(),
}).refine(({ movementId, deleted }) => deleted || !!movementId, 'Choose a count adjustment to restore.')

export type StockSettingsInput = z.input<typeof stockSettingsSchema>
export type StockThresholdInput = z.input<typeof stockThresholdSchema>
export type StockPurchaseInput = z.input<typeof stockPurchaseSchema>
export type CheckoutPurchaseInput = z.input<typeof checkoutPurchaseSchema>
export type StockCountInput = z.input<typeof stockCountSchema>
export type CountHistoryChangeInput = z.input<typeof countHistoryChangeSchema>
export type ExistingStockInput = z.input<typeof existingStockSchema>
type StockProduct = Pick<Product, 'id' | 'trackStock' | 'stockUnits' | 'priceMinor' | 'minSellingPriceMinor' | 'maxSellingPriceMinor'>
export type ProductStockUnit = NonNullable<Product['stockUnits']>[number]

export function stockUnitDefinitionId(definition: ProductStockUnit['definition']) {
  return typeof definition === 'string' ? definition : definition?.id
}

export function stockUnitIdentity(productId: string, unitKey: string) {
  return productId + ':' + unitKey
}

export function stockProductHref(productId: string) {
  return '/stock/products/' + encodeURIComponent(productId)
}

export function stockRestockHref(productId: string) {
  return '/stock/restock?product=' + encodeURIComponent(productId)
}

export function stockUnits(product: StockProduct) {
  const base = product.stockUnits?.find(({ key }) => key === baseStockUnit)
  const units: ProductStockUnit[] = product.trackStock && product.stockUnits?.length
    ? product.stockUnits
    : [{ key: baseStockUnit, name: pieceDefinition.name, pieces: 1, definition: pieceDefinition.id,
        buy: false, sell: true, externalCode: base?.externalCode, fallbackCostMinor: null,
        minSellingPriceMinor: product.minSellingPriceMinor, maxSellingPriceMinor: product.maxSellingPriceMinor }]
  const firstSellable = units.find(({ sell }) => sell)?.key
  return units.map((unit) => ({
    ...unit,
    priceMinor: unit.key === firstSellable ? product.priceMinor : unit.priceMinor ?? 0,
    code: productScanCode(product.id, unit.key),
  }))
}

type FallbackUnit = { fallbackCostMinor?: number | null; fallbackCostSubminor?: number | null; pieces: number }
export type StockFallback = { pieces: number; costMinor: number; costSubminor?: number }

export function stockFallback(unit?: FallbackUnit): StockFallback | null {
  if (unit?.fallbackCostMinor == null) return null
  return { pieces: unit.pieces, costMinor: unit.fallbackCostMinor,
    ...(unit.fallbackCostSubminor != null && { costSubminor: unit.fallbackCostSubminor }) }
}

export function stockCountFallback(product: StockProduct) {
  const units = stockUnits(product)
  return stockFallback(units.find(({ buy, fallbackCostMinor }) => buy && fallbackCostMinor != null)
    ?? units.find(({ sell, fallbackCostMinor }) => sell && fallbackCostMinor != null))
}

export function productScanCode(productId: string, key: string) {
  const piece = key === baseStockUnit
  const identity = (piece ? productId : key).replaceAll('-', '').toUpperCase()
  return generatedCodePrefix + (piece ? '' : 'U-') + identity
}

export function findScan<T extends StockProduct>(products: readonly T[], input: string, purpose: 'buy' | 'sell') {
  const code = input.trim().toUpperCase()
  if (!code) return undefined
  for (const product of products) {
    const unit = stockUnits(product).find((candidate) =>
      candidate[purpose] && (candidate.code === code || candidate.externalCode === code))
    if (unit) return { product, unit }
  }
}

export function checkedStockAmount(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maxStockAmount) throw new Error('The stock cost or purchase total is too large.')
  return value
}

export function proportionalStockCost(cost: number, numerator: number, denominator: number) {
  const amount = BigInt(cost) * BigInt(numerator)
  return Number((amount * 2n + BigInt(denominator)) / (2n * BigInt(denominator)))
}

export function allocatedPurchaseCost(totalMinor: number, pieces: number, previouslyUsed: number, used: number) {
  return proportionalStockCost(totalMinor, previouslyUsed + used, pieces) - proportionalStockCost(totalMinor, previouslyUsed, pieces)
}

type PurchasePrice = { quantity: number; unitPriceMinor: number; lineTotalMinor?: number | null }

export function purchaseLineTotal({ quantity, unitPriceMinor, lineTotalMinor }: PurchasePrice) {
  return lineTotalMinor ?? quantity * unitPriceMinor
}

export function purchaseAmounts(quantity: number, priceMinor: number, excludedVatMinor: number, lineTotalMinor?: number | null) {
  const totalMinor = checkedStockAmount(purchaseLineTotal({ quantity, unitPriceMinor: priceMinor, lineTotalMinor }))
  if (excludedVatMinor > totalMinor) throw new Error('Purchase VAT cannot be greater than the line total.')
  return { totalMinor, costMinor: totalMinor - excludedVatMinor }
}

export function checkoutPurchaseLot(onHand: number, purchased: number, salePieces: number, reservedSoFar: number) {
  const reserved = Math.min(purchased, salePieces - reservedSoFar)
  const excess = purchased - reserved
  const availableExcess = Math.min(excess, Math.max(0, onHand - reservedSoFar + excess))
  return { reserved, remainingPieces: reserved + availableExcess }
}

type StockSaleLine = { productId?: string; quantityMilliunits: number; piecesPerUnit?: number }

export function stockSalePiecesByProduct(lines: readonly StockSaleLine[]) {
  const quantities = new Map<string, number>()
  for (const { productId, quantityMilliunits, piecesPerUnit = 1 } of lines) {
    if (productId) quantities.set(productId, (quantities.get(productId) ?? 0) + quantityMilliunits / 1000 * piecesPerUnit)
  }
  return quantities
}

export function suggestedPurchaseQuantity(missingPieces: number, piecesPerUnit: number) {
  return Math.min(maxPurchaseQuantity, Math.max(1, Math.ceil(missingPieces / piecesPerUnit)))
}

export function stockShortages<T extends Pick<Product, 'id' | 'trackStock' | 'stockOnHand' | 'nameEnglish'>>(
  products: readonly T[], lines: readonly StockSaleLine[],
) {
  const quantities = stockSalePiecesByProduct(lines)
  return products.filter(({ id, trackStock, stockOnHand }) =>
    trackStock && quantities.has(id) && (quantities.get(id) ?? 0) > (stockOnHand ?? 0))
}

export function stockLevel({ stockOnHand = 0, lowStockThreshold }: Pick<Product, 'stockOnHand' | 'lowStockThreshold'>): Exclude<StockLevel, 'allStock'> {
  const count = stockOnHand ?? 0
  if (count < 0) return 'negative'
  if (count === 0) return 'zero'
  return lowStockThreshold != null && count <= lowStockThreshold ? 'low' : 'inStock'
}

export function soldStockQuantity(item: Pick<Invoice['items'][number], 'stock' | 'quantityMilliunits'>) {
  return item.stock?.pieces == null ? item.quantityMilliunits : item.stock.pieces * 1_000
}
