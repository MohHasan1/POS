import { z } from 'zod'

export type ProductCategorySummary = { id: string; name: string; archived: boolean }

export const uncategorized = '__uncategorized__'
export const allCategories = '__all_categories__'
export const categoryNameSchema = z.string().trim().min(1).max(80).transform((name) => name.replace(/\s+/g, ' '))
export const categoryInputSchema = z.uuid().nullable().optional()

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
