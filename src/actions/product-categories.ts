'use server'

import { revalidatePath } from 'next/cache'

import { requirePosAccess } from '@/lib/require-pos-access'
import type { SaveProductCategoryInput } from '@/lib/product-categories'
import { saveProductCategory, setProductCategoryArchived } from '@/services/product-categories'

async function saveCategory(operation: () => Promise<unknown>) {
  await requirePosAccess()
  try {
    await operation()
    for (const path of ['/products', '/products/categories', '/products/stats', '/stock', '/checkout', '/historical-sales', '/service-board']) {
      revalidatePath(path)
    }
    revalidatePath('/stock/products/[id]', 'page')
    return { ok: true as const }
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : 'Unable to save category.' }
  }
}

export async function saveProductCategoryAction(input: SaveProductCategoryInput) {
  return saveCategory(() => saveProductCategory(input))
}

export async function setProductCategoryArchivedAction(id: string, archived: boolean) {
  return saveCategory(() => setProductCategoryArchived(id, archived))
}
