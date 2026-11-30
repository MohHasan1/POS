'use server'

import { revalidatePath } from 'next/cache'

import { requirePosAccess } from '@/lib/require-pos-access'
import type { StockCountInput, StockPurchaseInput, StockSettingsInput } from '@/lib/stock'
import { adjustStockCount, saveStockSettings } from '@/services/stock'
import { postStockPurchase } from '@/services/stock-purchases'

async function saveStock<T>(save: () => Promise<T>) {
  await requirePosAccess()
  try {
    const data = await save()
    revalidatePath('/stock', 'layout')
    revalidatePath('/checkout')
    revalidatePath('/products')
    revalidatePath('/service-board')
    revalidatePath('/money/we-owe')
    revalidatePath('/expenses')
    revalidatePath('/expenses/stock-purchases')
    revalidatePath('/reports')
    revalidatePath('/reports/cash')
    return { ok: true as const, data }
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : 'Unable to save the stock change.' }
  }
}

export async function postStockPurchaseAction(input: StockPurchaseInput) {
  return saveStock(() => postStockPurchase(input))
}

export async function saveStockSettingsAction(input: StockSettingsInput) {
  return saveStock(() => saveStockSettings(input))
}

export async function adjustStockCountAction(input: StockCountInput) {
  return saveStock(() => adjustStockCount(input))
}
