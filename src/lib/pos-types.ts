import type { Employee, Product } from '@/payload-types'

export const DEFAULT_INVOICE_ADDRESS = 'Riyadh, Saudi Arabia'
export const PRODUCT_INTERNAL_INFO_MAX_LENGTH = 250

export type ProductSummary = Pick<
  Product,
  | 'active'
  | 'category'
  | 'id'
  | 'internalInfo'
  | 'lastStockUnitCostMinor'
  | 'maxSellingPriceMinor'
  | 'minSellingPriceMinor'
  | 'nameArabic'
  | 'nameBangla'
  | 'nameEnglish'
  | 'priceIncludesVat'
  | 'priceMinor'
  | 'sku'
  | 'trackStock'
  | 'stockOnHand'
  | 'stockUnits'
  | 'translations'
  | 'unitCostMinor'
  | 'vatCategory'
>

export type EmployeeSummary = Pick<
  Employee,
  'active' | 'compensationType' | 'employeeCode' | 'id' | 'name' | 'role'
>

export type BuyerInput = {
  address?: string
  identification?: string
  name?: string
  vatNumber?: string
}

export type CheckoutItemInput = {
  descriptionArabic?: string
  descriptionBangla?: string
  descriptionEnglish?: string
  priceIncludesVat?: boolean
  productId?: string
  stockUnitKey?: string
  quantityMilliunits: number
  unitPriceMinor: number
  lineSubtotalMinor?: number
  vatCategory?: Product['vatCategory']
  translations?: Array<{ language: string; name: string }>
}

export type FinalizeInvoiceInput = {
  adjustedSubtotalMinor?: number
  buyer?: BuyerInput
  customerPersonId?: string
  employeeId?: string | null
  idempotencyKey: string
  invoiceType: 'sales' | 'simplified' | 'standard'
  items: CheckoutItemInput[]
}
