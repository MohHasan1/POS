import { z } from 'zod'

import type { Product, StockMovement } from '@/payload-types'
import type { MarketProfile } from './market'
import { formatStockRate, stockCostRateSubminor, stockRateSnapshot, stockRateTotal } from './stock-cost-rate'
import type { BuyingEstimate } from './product-pricing'
import { baseStockUnit, maxStockAmount, maxStockPieces, proportionalStockCost, stockCostRateSchema, stockUnitKeySchema, stockUnits } from './stock'

type CountProduct = Pick<Product, 'id' | 'trackStock' | 'stockUnits' | 'priceMinor'>
export type CountPrice = {
  unitKey: string
  unitName: string
  pieces: number
  amountMinor: number
  amountSubminor?: number
  source: Exclude<BuyingEstimate['source'], 'stock'> | 'manual'
}

export function countPriceUnits(product: CountProduct) {
  const units = stockUnits(product).filter(({ buy, sell }) => buy || sell)
  const options = units.map(({ key, name, pieces, sell }) => ({ key, name, pieces, sell }))
  return options.some(({ key }) => key === baseStockUnit) ? options :
    [...options, { key: baseStockUnit, name: 'Piece', pieces: 1, sell: false }]
}

export function resolveCountPrice(
  product: CountProduct, estimates: Record<string, BuyingEstimate>,
  unitKey?: string, manualMinor?: number, manualSubminor?: number,
): CountPrice | undefined {
  const units = countPriceUnits(product)
  const selected = unitKey ? units.find(({ key }) => key === unitKey) : units.find(({ sell }) => sell) ?? units[0]
  if (!selected) throw new Error('Choose an available cost unit.')
  if (manualSubminor !== undefined) {
    return { unitKey: selected.key, unitName: selected.name, pieces: selected.pieces, ...stockRateSnapshot(manualSubminor), source: 'manual' }
  }
  if (manualMinor !== undefined) {
    return { unitKey: selected.key, unitName: selected.name, pieces: selected.pieces, amountMinor: manualMinor, source: 'manual' }
  }
  const priced = (unit: typeof selected) => {
    const estimate = estimates[unit.key]
    if (!estimate || estimate.source === 'stock') return undefined
    return { unitKey: unit.key, unitName: unit.name, pieces: unit.pieces, ...estimate, source: estimate.source }
  }
  // Preserve the exact price and unit size when using another unit's estimate.
  const available = units.flatMap((unit) => {
    const price = priced(unit)
    return price ? [price] : []
  })
  const priority = ['fallback', 'sameUnit', 'allPurchases', 'configured']
  return priced(selected) ?? available.sort((a, b) => priority.indexOf(a.source) - priority.indexOf(b.source))[0]
}

export function countValue(price: CountPrice | undefined, pieces: number) {
  return price ? stockRateTotal(price.amountMinor, price.amountSubminor, pieces, price.pieces) : 0
}

/** Show sub-minor-unit buying rates with extra precision without rounding stored lot costs. */
export function formatCountCostPerPiece(amountMinor: number, pieces: number, market: MarketProfile, amountSubminor?: number) {
  const rate = stockCostRateSubminor(amountMinor, amountSubminor)
  const rounded = proportionalStockCost(rate, 1, pieces)
  const approximate = BigInt(rounded) * BigInt(pieces) !== BigInt(rate)
  const formatted = formatStockRate(0, rounded, market, market.locale)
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
  manualSubminor: stockCostRateSchema.optional(),
  note: z.string().trim().max(500).optional(),
})
export type CountCostCorrectionInput = z.input<typeof countCostCorrectionSchema>
export type MissingCountCostRow = {
  lot: StockMovement
  product: Product
  price?: CountPrice
}
