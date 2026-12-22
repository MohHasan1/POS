import { z } from 'zod'

import type { Product, StockMovement } from '@/payload-types'
import type { MarketProfile } from './market'
import { formatMoney } from './money'
import type { BuyingEstimate } from './product-pricing'
import { baseStockUnit, maxStockAmount, maxStockPieces, proportionalStockCost, stockUnitKeySchema, stockUnits } from './stock'

type CountProduct = Pick<Product, 'id' | 'trackStock' | 'stockUnits' | 'priceMinor'>
export type CountPrice = {
  unitKey: string
  unitName: string
  pieces: number
  amountMinor: number
  source: BuyingEstimate['source'] | 'manual'
}

export function countPriceUnits(product: CountProduct) {
  const units = stockUnits(product).filter(({ buy, sell }) => buy || sell)
  const options = units.map(({ key, name, pieces, sell }) => ({ key, name, pieces, sell }))
  return options.some(({ key }) => key === baseStockUnit) ? options :
    [...options, { key: baseStockUnit, name: 'Piece', pieces: 1, sell: false }]
}

export function resolveCountPrice(
  product: CountProduct, estimates: Record<string, BuyingEstimate>,
  unitKey?: string, manualMinor?: number,
): CountPrice | undefined {
  const units = countPriceUnits(product)
  const selected = unitKey ? units.find(({ key }) => key === unitKey) : units.find(({ sell }) => sell) ?? units[0]
  if (!selected) throw new Error('Choose an available cost unit.')
  if (manualMinor !== undefined) {
    return { unitKey: selected.key, unitName: selected.name, pieces: selected.pieces, amountMinor: manualMinor, source: 'manual' }
  }
  const priced = (unit: typeof selected) => {
    const estimate = estimates[unit.key]
    return estimate && { unitKey: unit.key, unitName: unit.name, pieces: unit.pieces, ...estimate }
  }
  // Preserve the exact price and unit size when using another unit's estimate.
  const available = units.flatMap((unit) => {
    const price = priced(unit)
    return price ? [price] : []
  })
  const priority = ['custom', 'sameUnit', 'allPurchases', 'configured']
  return priced(selected) ?? available.sort((a, b) => priority.indexOf(a.source) - priority.indexOf(b.source))[0]
}

export function countValue(price: CountPrice | undefined, pieces: number) {
  return price ? proportionalStockCost(price.amountMinor, pieces, price.pieces) : 0
}

/** Show sub-minor-unit buying rates with extra precision without rounding stored lot costs. */
export function formatCountCostPerPiece(amountMinor: number, pieces: number, market: MarketProfile) {
  const perPiece = amountMinor / pieces
  if (Number.isInteger(perPiece)) return formatMoney(perPiece, market, market.locale)
  const extraDigits = 2
  const scale = 10 ** extraDigits
  const rounded = proportionalStockCost(amountMinor, scale, pieces)
  const approximate = BigInt(rounded) * BigInt(pieces) !== BigInt(amountMinor) * BigInt(scale)
  const formatted = formatMoney(rounded, { ...market, minorUnitDigits: market.minorUnitDigits + extraDigits }, market.locale)
  return approximate ? '≈ ' + formatted : formatted
}

type CostMarker = Pick<StockMovement, 'kind' | 'costMinor' | 'estimatedPieces' | 'countCostSource'>
export function isUnpricedCount(lot: CostMarker) {
  return lot.kind === 'count' && (lot.countCostSource === 'unpriced' ||
    (!lot.countCostSource && lot.costMinor === 0 && lot.estimatedPieces !== 0))
}

export function isLegacyUnpricedCount(lot: CostMarker) {
  return isUnpricedCount(lot) && !lot.countCostSource && lot.estimatedPieces == null
}

export const countCostCorrectionSchema = z.object({
  id: z.uuid(), productId: z.uuid(), movementId: z.uuid(),
  expectedRemainingPieces: z.int().positive().max(maxStockPieces),
  expectedRemainingCostMinor: z.int().min(0).max(maxStockAmount),
  expectedNewCostMinor: z.int().min(0).max(maxStockAmount),
  unitKey: stockUnitKeySchema.optional(),
  manualMinor: z.int().min(0).max(maxStockAmount).optional(),
  note: z.string().trim().max(500).optional(),
})
export type CountCostCorrectionInput = z.input<typeof countCostCorrectionSchema>
export type MissingCountCostRow = {
  lot: StockMovement
  product: Product
  price?: CountPrice
}
