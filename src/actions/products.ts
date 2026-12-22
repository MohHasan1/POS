'use server'

import { requirePosAccess } from '@/lib/require-pos-access'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { PRODUCT_INTERNAL_INFO_MAX_LENGTH, type ProductSummary } from '@/lib/pos-types'
import { categoryInputSchema } from '@/lib/product-categories'
import { stockUnitDefinitionIdSchema } from '@/lib/stock-unit-definitions'
import {
  createProduct,
  setProductActive,
  updateProduct,
  type ProductInput,
} from '@/services/products'
import { getShopSettings } from '@/services/settings'

const optionalText = z
  .string()
  .trim()
  .max(160)
  .transform((value) => value || undefined)
const productSchema = z.object({
  nameEnglish: z.string().trim().min(1, 'English name is required.').max(160),
  nameBangla: optionalText,
  nameArabic: optionalText,
  translations: z
    .array(
      z.object({
        language: z.string().trim().min(2).max(16),
        name: z.string().trim().min(1).max(160),
      }),
    )
    .default([]),
  sku: optionalText,
  category: categoryInputSchema,
  internalInfo: z.string().trim().max(PRODUCT_INTERNAL_INFO_MAX_LENGTH).regex(/^[^\r\n]*$/)
    .transform((value) => value || null).nullable().optional(),
  priceMinor: z.number().int().min(0).max(100_000_000),
  unitCostMinor: z.number().int().min(0).max(100_000_000).nullable().optional(),
  vatCategory: z.enum(['standard', 'zero', 'exempt']),
  priceIncludesVat: z.boolean(),
})

const createProductSchema = productSchema.extend({
  trackStock: z.boolean().optional(),
  initialStockUnitId: stockUnitDefinitionIdSchema.optional(),
})

export type ProductActionInput = z.input<typeof createProductSchema>
export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export async function createProductAction(
  input: ProductActionInput,
): Promise<ActionResult<ProductSummary>> {
  await requirePosAccess()
  const parsed = createProductSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }

  try {
    const settings = await getShopSettings()
    if (!settings.countryCode) throw new Error('Choose a country before creating products.')
    const product = await createProduct({
      ...parsed.data,
      priceIncludesVat:
        settings.countryCode === 'SA' ? (settings.defaultPriceIncludesVat ?? false) : false,
      vatCategory: settings.countryCode === 'SA' ? parsed.data.vatCategory : 'exempt',
    })
    revalidatePath('/products')
    revalidatePath('/products/stats')
    revalidatePath('/products/categories')
    revalidatePath('/checkout')
    revalidatePath('/historical-sales')
    revalidatePath('/service-board')
    if (product.trackStock) revalidatePath('/stock', 'layout')
    return { ok: true, data: product }
  } catch (error) {
    return { ok: false, error: messageFrom(error) }
  }
}

export async function updateProductAction(
  id: string,
  input: ProductActionInput,
): Promise<ActionResult<ProductSummary>> {
  await requirePosAccess()
  const parsed = productSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }

  try {
    const product = await updateProduct(id, parsed.data as ProductInput)
    revalidatePath('/products')
    revalidatePath('/products/stats')
    revalidatePath('/products/categories')
    revalidatePath('/checkout')
    revalidatePath('/historical-sales')
    revalidatePath('/service-board')
    revalidatePath('/stock', 'layout')
    return { ok: true, data: product }
  } catch (error) {
    return { ok: false, error: messageFrom(error) }
  }
}

export async function setProductActiveAction(id: string, active: boolean): Promise<ActionResult> {
  await requirePosAccess()
  try {
    await setProductActive(id, active)
    revalidatePath('/products')
    revalidatePath('/products/stats')
    revalidatePath('/checkout')
    revalidatePath('/historical-sales')
    revalidatePath('/service-board')
    return { ok: true }
  } catch (error) {
    return { ok: false, error: messageFrom(error) }
  }
}
