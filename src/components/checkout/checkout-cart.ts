import type { ProductSummary } from '@/lib/pos-types'

export type CartItem = {
  key: string
  productId?: string
  stockUnitKey?: string
  stockUnitName?: string
  piecesPerUnit?: number
  descriptionEnglish: string
  descriptionBangla?: string
  descriptionArabic: string
  unitPriceMinor: number
  unitCostMinor?: number | null
  quantityMilliunits: number
  vatCategory: ProductSummary['vatCategory']
  priceIncludesVat: boolean
  translations?: Array<{ language: string; name: string }>
}
