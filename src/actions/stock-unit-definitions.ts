'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { requirePosAccess } from '@/lib/require-pos-access'
import { createStockUnitDefinition, setStockUnitDefinitionArchived } from '@/services/stock-unit-definitions'

async function saveDefinition(save: () => Promise<unknown>) {
  await requirePosAccess('/stock/units')
  try {
    await save()
    revalidatePath('/stock', 'layout')
    revalidatePath('/stock/units')
    revalidatePath('/stock/products/[id]', 'page')
    revalidatePath('/products')
    revalidatePath('/checkout')
    revalidatePath('/historical-sales')
    revalidatePath('/service-board')
    return { ok: true as const }
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : 'Unable to save the unit.' }
  }
}

export async function createStockUnitDefinitionAction(input: { name: string; pieces: number }) {
  return saveDefinition(() => createStockUnitDefinition(input))
}

export async function setStockUnitDefinitionArchivedAction(id: string, archived: boolean) {
  return saveDefinition(() => setStockUnitDefinitionArchived(id, z.boolean().parse(archived)))
}
