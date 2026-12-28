import type { ProductSummary } from './pos-types'
import { stockUnits } from './stock'

export type CartStockLine = {
  productId?: string
  stockUnitKey?: string
  quantityMilliunits: number
}

export type CartStockSuggestion = {
  productId: string
  unitKey: string
  quantity: number
}

type BuyingUnit = ReturnType<typeof stockUnits>[number]

function buyingUnit(units: BuyingUnit[], pieces: number, preferredKey?: string) {
  const preferred = units.find(({ key }) => key === preferredKey)
  if (preferred && pieces % preferred.pieces === 0) return preferred
  // Prefer the unit with the least excess stock, then the smaller unit.
  return units.reduce((best, unit) => {
    const excess = Math.ceil(pieces / unit.pieces) * unit.pieces - pieces
    const bestExcess = Math.ceil(pieces / best.pieces) * best.pieces - pieces
    return excess < bestExcess || (excess === bestExcess && unit.pieces < best.pieces) ? unit : best
  })
}

export function cartStockSuggestions(products: ProductSummary[], cart: readonly CartStockLine[], mode: 'restock' | 'purchase') {
  const lines = new Map<string, CartStockLine[]>()
  for (const line of cart) {
    if (!line.productId || !line.stockUnitKey || line.quantityMilliunits <= 0) continue
    const group = lines.get(line.productId) ?? []
    group.push(line)
    lines.set(line.productId, group)
  }

  const suggestions: CartStockSuggestion[] = []
  for (const product of products) {
    const items = lines.get(product.id)
    if (!items || !product.active || !product.trackStock) continue
    const units = stockUnits(product)
    const buying = units.filter(({ buy }) => buy)
    if (!buying.length) continue

    const piecesByUnit = new Map<string, number>()
    for (const item of items) {
      const unit = units.find(({ key, sell }) => sell && key === item.stockUnitKey)
      if (!unit) continue
      const pieces = item.quantityMilliunits * unit.pieces / 1000
      piecesByUnit.set(unit.key, (piecesByUnit.get(unit.key) ?? 0) + pieces)
    }
    if (!piecesByUnit.size) continue

    if (mode === 'restock') {
      const needed = [...piecesByUnit.values()].reduce((sum, pieces) => sum + pieces, 0)
      const missing = Math.max(0, needed - (product.stockOnHand ?? 0))
      const preferred = piecesByUnit.size === 1 ? items[0].stockUnitKey : undefined
      const unit = buyingUnit(buying, missing, preferred)
      suggestions.push({ productId: product.id, unitKey: unit.key, quantity: Math.ceil(missing / unit.pieces) })
      continue
    }

    const purchases = new Map<string, number>()
    for (const [key, pieces] of piecesByUnit) {
      const unit = buyingUnit(buying, pieces, key)
      purchases.set(unit.key, (purchases.get(unit.key) ?? 0) + pieces)
    }
    for (const [key, pieces] of purchases) {
      const unit = buying.find((unit) => unit.key === key)!
      suggestions.push({ productId: product.id, unitKey: key, quantity: Math.ceil(pieces / unit.pieces) })
    }
  }
  return suggestions
}
