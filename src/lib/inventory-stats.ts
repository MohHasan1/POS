import { z } from 'zod'

import type { Product, StockMovement } from '@/payload-types'
import type { MarketProfile } from './market'
import type { Dictionary } from './localization'
import { allCategories, productCategoryId, uncategorized } from './product-categories'
import { proportionalStockCost, stockLevel, stockLevels, stockUnits, type StockLevel } from './stock'
import { isUnpricedCount } from './stock-count-cost'
import { VAT_RATES_BPS } from './vat'

export type InventoryLot = Pick<StockMovement, 'kind' | 'costMinor' | 'remainingPieces' | 'remainingCostMinor' | 'estimatedPieces' | 'countCostSource'>
export type InventoryRow = {
  product: Product
  category: string
  level: Exclude<StockLevel, 'allStock'> | 'untracked'
  onHand: number
  pieces: number
  stockCostMinor: number
  missingCostPieces: number
  inconsistent: boolean
  sellingValueMinor: number | null
  grossProfitMinor: number | null
}

export function valueInventoryProduct(product: Product, lots: readonly InventoryLot[], market: MarketProfile): InventoryRow {
  const onHand = product.trackStock ? product.stockOnHand ?? 0 : 0
  const pieces = Math.max(0, onHand)
  const lotPieces = lots.reduce((sum, lot) => sum + lot.remainingPieces, 0)
  const inconsistent = !!product.trackStock && lotPieces !== pieces
  let stockCostMinor = 0
  let missingCostPieces = Math.max(0, pieces - lotPieces)
  if (pieces > 0 && lotPieces <= pieces) {
    for (const lot of lots) {
      // Legacy zero-cost counts have ambiguous cost provenance. New explicitly
      // free counts have zero estimated pieces and are known zero-cost stock.
      if (isUnpricedCount(lot)) {
        missingCostPieces += lot.remainingPieces
      } else {
        stockCostMinor += lot.remainingCostMinor
      }
    }
  } else if (lotPieces > pieces) {
    missingCostPieces = pieces
  }

  let sellingValueMinor: number | null = 0
  if (pieces > 0) {
    const unit = stockUnits(product).find(({ sell }) => sell)
    sellingValueMinor = unit ? proportionalStockCost(unit.priceMinor, pieces, unit.pieces) : null
    if (sellingValueMinor !== null && !Number.isSafeInteger(sellingValueMinor)) sellingValueMinor = null
    if (sellingValueMinor !== null && market.taxMode === 'saudiVat' && product.priceIncludesVat) {
      sellingValueMinor = proportionalStockCost(sellingValueMinor, 10_000, 10_000 + VAT_RATES_BPS[product.vatCategory])
    }
  }
  return {
    product, category: productCategoryId(product.category) ?? uncategorized,
    level: product.trackStock ? stockLevel(product) : 'untracked',
    onHand, pieces, stockCostMinor, missingCostPieces, inconsistent, sellingValueMinor,
    grossProfitMinor: missingCostPieces || inconsistent || sellingValueMinor === null ? null : sellingValueMinor - stockCostMinor,
  }
}

export function summarizeInventory(rows: readonly InventoryRow[]) {
  let sellingValueUnknown = false
  const totals = {
    productCount: rows.length, stockedProducts: 0, pieces: 0, stockCostMinor: 0,
    sellingValueMinor: 0, missingCost: 0, low: 0, zero: 0, negative: 0, inconsistent: 0, needsReview: 0,
  }
  for (const row of rows) {
    if (row.pieces > 0) totals.stockedProducts++
    totals.pieces += row.pieces
    totals.stockCostMinor += row.stockCostMinor
    totals.sellingValueMinor += row.sellingValueMinor ?? 0
    if (row.sellingValueMinor === null) sellingValueUnknown = true
    if (row.missingCostPieces > 0) totals.missingCost++
    if (row.inconsistent) totals.inconsistent++
    if (row.missingCostPieces || row.inconsistent) totals.needsReview++
    if (row.level === 'low' || row.level === 'zero' || row.level === 'negative') totals[row.level]++
  }
  const complete = !totals.missingCost && !totals.inconsistent && !sellingValueUnknown
  return {
    ...totals, sellingValueMinor: sellingValueUnknown ? null : totals.sellingValueMinor,
    grossProfitMinor: complete ? totals.sellingValueMinor - totals.stockCostMinor : null,
  }
}

export const inventoryLevels = [...stockLevels, 'missingCost', 'untracked'] as const
export const inventorySorts = ['cost', 'selling', 'quantity', 'name', 'profit'] as const

export function inventoryQuery(params: { q?: string; category?: string; level?: string; sort?: string; page?: string }) {
  return {
    search: z.string().trim().max(120).catch('').parse(params.q),
    category: z.union([z.uuid(), z.literal(allCategories), z.literal(uncategorized)]).catch(allCategories).parse(params.category),
    level: z.enum(inventoryLevels).catch('allStock').parse(params.level),
    sort: z.enum(inventorySorts).catch('cost').parse(params.sort),
    page: z.coerce.number().int().min(1).max(100_000).catch(1).parse(params.page),
  }
}
export type InventoryFilter = ReturnType<typeof inventoryQuery>

export function inventoryFilterLabels(dictionary: Dictionary) {
  const copy = dictionary.inventoryStats
  return {
    levelLabels: {
      allStock: dictionary.stock.allStock, inStock: dictionary.stock.inStock, low: dictionary.stock.low,
      zero: dictionary.stock.zero, negative: dictionary.stock.negative, missingCost: copy.missingCost, untracked: copy.untracked,
    },
    sortLabels: {
      cost: copy.sortCost, selling: copy.sortSelling, quantity: copy.sortQuantity, name: copy.sortName, profit: copy.sortProfit,
    },
  }
}

export function inventoryHref(filter: InventoryFilter, print = false) {
  const params = new URLSearchParams()
  if (filter.search) params.set('q', filter.search)
  if (filter.category !== allCategories) params.set('category', filter.category)
  if (filter.level !== 'allStock') params.set('level', filter.level)
  if (filter.sort !== 'cost') params.set('sort', filter.sort)
  if (!print && filter.page > 1) params.set('page', String(filter.page))
  return '/products/stats' + (print ? '/print' : '') + (params.size ? '?' + params : '')
}

export function filterInventory(rows: readonly InventoryRow[], filter: InventoryFilter) {
  const query = filter.search.toLocaleLowerCase()
  const matching = rows.filter((row) =>
    (filter.category === allCategories || row.category === filter.category) &&
    (filter.level === 'allStock' ||
      (filter.level === 'missingCost' ? row.missingCostPieces > 0 || row.inconsistent : row.level === filter.level)) &&
    [row.product.nameEnglish, row.product.nameArabic, row.product.nameBangla, row.product.sku,
      ...(row.product.translations ?? []).map(({ name }) => name)]
      .some((name) => name?.toLocaleLowerCase().includes(query)))
  const value = (row: InventoryRow) => {
    switch (filter.sort) {
      case 'selling': return row.sellingValueMinor ?? -Infinity
      case 'quantity': return row.pieces
      case 'profit': return row.grossProfitMinor ?? -Infinity
      case 'cost': return row.stockCostMinor
      default: return 0
    }
  }
  return matching.sort((left, right) => value(right) - value(left) ||
    left.product.nameEnglish.localeCompare(right.product.nameEnglish) || left.product.id.localeCompare(right.product.id))
}

export function inventoryByCategory(rows: readonly InventoryRow[]) {
  const groups = new Map<string, InventoryRow[]>()
  for (const row of rows) {
    const group = groups.get(row.category) ?? []
    group.push(row)
    groups.set(row.category, group)
  }
  const summaries = [...groups].map(([category, products]) => ({ category, ...summarizeInventory(products) }))
  const total = summaries.reduce((sum, group) => sum + group.stockCostMinor, 0)
  return summaries.map((group) => ({ ...group, costShare: total ? group.stockCostMinor / total * 100 : 0 }))
    .sort((left, right) => right.stockCostMinor - left.stockCostMinor || left.category.localeCompare(right.category))
}
