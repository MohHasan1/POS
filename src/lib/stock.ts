import type { Invoice, Product } from '@/payload-types'
import { z } from 'zod'

export const baseStockUnit = 'piece'
export const generatedCodePrefix = 'QP-'
export const maxStockAmount = 99_999_999_999
export const maxStockPieces = 1_000_000_000
const maxPurchaseQuantity = 100_000
export const stockLevels = ['allStock', 'inStock', 'low', 'zero', 'negative'] as const
export type StockLevel = (typeof stockLevels)[number]

export const stockUnitKeySchema = z.union([z.literal(baseStockUnit), z.uuid()])
const optionalText = (length: number) => z.string().trim().max(length).optional()

export const stockUnitSizeSchema = z.object({
  name: z.string().trim().min(1).max(60),
  pieces: z.int().min(1).max(100_000),
})

export const stockSettingsSchema = z.object({
  productId: z.uuid(),
  trackStock: z.boolean(),
  lowStockThreshold: z.int().min(0).max(maxStockPieces).optional(),
  units: z.array(stockUnitSizeSchema.extend({
    key: stockUnitKeySchema,
    buy: z.boolean(),
    sell: z.boolean(),
    priceMinor: z.int().min(0).max(100_000_000).optional(),
    fallbackCostMinor: z.int().min(0).max(maxStockAmount).nullable().optional(),
    externalCode: optionalText(80),
  })).min(1).max(30),
})

const paymentAccount = z.enum(['cash', 'bank'])
export const stockPurchaseSchema = z.object({
  id: z.uuid(),
  supplierId: z.uuid().optional(),
  supplierDate: z.iso.date().optional(),
  dueDate: z.iso.date().optional(),
  reference: optionalText(120),
  note: optionalText(500),
  items: z.array(z.object({
    productId: z.uuid(),
    unitKey: stockUnitKeySchema,
    quantity: z.int().min(1).max(maxPurchaseQuantity),
    unitPriceMinor: z.int().min(0).max(maxStockAmount),
    excludedVatMinor: z.int().min(0).max(maxStockAmount).optional(),
  })).min(1).max(100),
  paymentMode: z.enum(['paid', 'partial', 'later']),
  paidMinor: z.int().min(0).max(maxStockAmount).optional(),
  paymentAccount: paymentAccount.optional(),
  bankName: optionalText(120),
  transactionReference: optionalText(120),
})

export const stockCountSchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  countedPieces: z.int().min(0).max(maxStockPieces),
  expectedRevision: z.int().min(0),
  unitCostMinor: z.int().min(0).max(maxStockAmount).optional(),
  note: z.string().trim().min(1).max(500),
})

export type StockSettingsInput = z.input<typeof stockSettingsSchema>
export type StockPurchaseInput = z.input<typeof stockPurchaseSchema>
export type StockCountInput = z.input<typeof stockCountSchema>
type StockProduct = Pick<Product, 'id' | 'trackStock' | 'stockUnits' | 'priceMinor'>

export function stockUnitIdentity(productId: string, unitKey: string) {
  return productId + ':' + unitKey
}

export function stockRestockHref(productId: string) {
  return '/stock/restock?product=' + encodeURIComponent(productId)
}

export function stockUnits(product: StockProduct) {
  const base = product.stockUnits?.find(({ key }) => key === baseStockUnit)
  const units = product.trackStock && product.stockUnits?.length
    ? product.stockUnits
    : [{ key: baseStockUnit, name: 'Piece', pieces: 1, buy: false, sell: true, externalCode: base?.externalCode, fallbackCostMinor: null }]
  const firstSellable = units.find(({ sell }) => sell)?.key
  return units.map((unit) => ({
    ...unit,
    priceMinor: unit.key === firstSellable ? product.priceMinor : unit.priceMinor ?? 0,
    code: productScanCode(product.id, unit.key),
  }))
}

type FallbackUnit = { fallbackCostMinor?: number | null; pieces: number }

export function stockFallback(unit?: FallbackUnit) {
  return unit?.fallbackCostMinor == null ? null : { pieces: unit.pieces, costMinor: unit.fallbackCostMinor }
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

export function purchaseAmounts(quantity: number, priceMinor: number, excludedVatMinor: number) {
  const totalMinor = checkedStockAmount(quantity * priceMinor)
  if (excludedVatMinor > totalMinor) throw new Error('Purchase VAT cannot be greater than the line total.')
  return { totalMinor, costMinor: totalMinor - excludedVatMinor }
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
