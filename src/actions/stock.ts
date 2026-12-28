'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { requirePosAccess } from '@/lib/require-pos-access'
import {
  stockUnits, type CountHistoryChangeInput, type ExistingStockInput, type StockCountInput,
  type StockPurchaseInput, type StockSettingsInput, type StockThresholdInput,
} from '@/lib/stock'
import { addExistingStockBatch, adjustStockCount, changeCountHistory, getRestockProducts, saveStockSettings, updateStockThreshold } from '@/services/stock'
import { correctCountCosts } from '@/services/stock-count-cost'
import { purgeCountHistory, type CountPurgeInput } from '@/services/stock-count-purge'
import type { CountCostCorrectionInput } from '@/lib/stock-count-cost'
import { getProductBuyingEstimates } from '@/services/product-pricing'
import { getRestockPrices, postStockPurchase } from '@/services/stock-purchases'

async function saveStock<T>(save: () => Promise<T>) {
  await requirePosAccess()
  try {
    const data = await save()
    revalidatePath('/')
    revalidatePath('/stock', 'layout')
    revalidatePath('/checkout')
    revalidatePath('/historical-sales')
    revalidatePath('/products')
    revalidatePath('/products/stats')
    revalidatePath('/products/[id]', 'page')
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

export async function addExistingStockAction(rows: ExistingStockInput[]) {
  return saveStock(async () => {
    const [first] = await addExistingStockBatch(rows)
    return { id: first.id }
  })
}

export async function getQuickRestockDetailsAction(productIds: string[], returnPath: '/checkout' | '/historical-sales') {
  await requirePosAccess(returnPath === '/historical-sales' ? '/historical-sales' : '/checkout')
  const ids = z.array(z.uuid()).min(1).max(100).safeParse(productIds)
  if (!ids.success) return { ok: false as const }
  const products = await getRestockProducts(ids.data)
  if (products.length !== ids.data.length || products.some((product) =>
    !product.active || !product.trackStock || !stockUnits(product).some(({ buy }) => buy))) {
    return { ok: false as const }
  }
  const [prices, estimates] = await Promise.all([getRestockPrices(products), getProductBuyingEstimates(products)])
  return { ok: true as const, products, prices, estimates }
}

export async function saveStockSettingsAction(input: StockSettingsInput) {
  return saveStock(() => saveStockSettings(input))
}

export async function updateStockThresholdAction(input: StockThresholdInput) {
  return saveStock(() => updateStockThreshold(input))
}

export async function adjustStockCountAction(input: StockCountInput) {
  return saveStock(() => adjustStockCount(input))
}

export async function changeCountHistoryAction(input: CountHistoryChangeInput) {
  return saveStock(() => changeCountHistory(input))
}

export async function correctCountCostsAction(inputs: CountCostCorrectionInput[], missingOnly = false) {
  return saveStock(() => correctCountCosts(inputs, missingOnly))
}

export async function purgeCountHistoryAction(input: CountPurgeInput) {
  return saveStock(() => purgeCountHistory(input))
}
