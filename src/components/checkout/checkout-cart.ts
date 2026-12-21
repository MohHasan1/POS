import type { BuyerInput, ProductSummary } from '@/lib/pos-types'

export type CartItem = {
  key: string
  productId?: string
  internalInfo?: string | null
  stockUnitKey?: string
  stockUnitName?: string
  piecesPerUnit?: number
  descriptionEnglish: string
  descriptionBangla?: string
  descriptionArabic: string
  unitPriceMinor: number
  lineSubtotalMinor?: number
  unitCostMinor?: number | null
  quantityMilliunits: number
  vatCategory: ProductSummary['vatCategory']
  priceIncludesVat: boolean
  translations?: Array<{ language: string; name: string }>
}

export function updateCartItemPricing(item: CartItem, changes: Partial<CartItem>): CartItem {
  const updated = { ...item, ...changes }
  if (updated.quantityMilliunits !== item.quantityMilliunits || updated.unitPriceMinor !== item.unitPriceMinor) {
    updated.lineSubtotalMinor = undefined
  }
  return updated
}

export type ReplacementDraft = {
  invoiceId: string
  invoiceNumber: string
  invoiceType: 'standard' | 'simplified'
  buyer: BuyerInput
  employeeId?: string
  personId?: string
  paidMinor: number
  creditMinor: number
  vatExcluded: boolean
  missingItems: boolean
  cart: CartItem[]
  restoredPieces: Record<string, number>
}
