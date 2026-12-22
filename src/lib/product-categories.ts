import { z } from 'zod'

export type ProductCategorySummary = {
  id: string
  name: string
  archived: boolean
  code?: string | null
  description?: string | null
}

export const uncategorized = '__uncategorized__'
export const allCategories = '__all_categories__'
export const CATEGORY_CODE_MAX_LENGTH = 24
export const CATEGORY_DESCRIPTION_MAX_LENGTH = 500
export const categoryNameSchema = z.string().trim().min(1).max(80).transform((name) => name.replace(/\s+/g, ' '))
export const categoryInputSchema = z.uuid().nullable().optional()
export const saveCategorySchema = z.object({
  id: z.uuid().optional(),
  name: categoryNameSchema,
  code: z.string().trim().max(CATEGORY_CODE_MAX_LENGTH).regex(/^[^\r\n]*$/)
    .transform((value) => value.toUpperCase() || null).nullable().optional(),
  description: z.string().trim().max(CATEGORY_DESCRIPTION_MAX_LENGTH)
    .transform((value) => value || null).nullable().optional(),
})
export type SaveProductCategoryInput = z.input<typeof saveCategorySchema>

export function categoryIdentity(name: string) {
  return name.normalize('NFKC').toLocaleLowerCase('en-US')
}

export function productCategoryId(category?: string | { id: string } | null) {
  return typeof category === 'string' ? category : category?.id
}

export function categoryFormValue(form: FormData) {
  const value = form.get('category')
  return typeof value === 'string' ? value === uncategorized ? null : value : undefined
}
