'use server'

import { revalidatePath } from 'next/cache'

import { requirePosAccess } from '@/lib/require-pos-access'
import type { GoalLink, GoalSourceKind } from '@/lib/savings-goals'
import {
  closeSavingsGoal, createSavingsGoal, editSavingsGoal, getSavingsGoalChoices, getSavingsGoalSource,
  getSavingsHistory, recordSavingsAdjustment, SavingsError,
  type CreateSavingsGoalInput, type EditSavingsGoalInput, type SavingsAdjustmentInput,
} from '@/services/savings-goals'

const path = '/money/goals'

async function savingsAction<T>(run: () => Promise<T>, update = false) {
  await requirePosAccess(path)
  try {
    const data = await run()
    if (update) revalidatePath(path)
    return { ok: true, data } as const
  } catch (error) {
    if (error instanceof SavingsError) return { ok: false, error: error.code } as const
    console.error('Savings goals request failed.', error)
    return { ok: false, error: 'unavailable' } as const
  }
}

export async function getSavingsChoicesAction(kind: Exclude<GoalSourceKind, 'custom'>) {
  return savingsAction(() => getSavingsGoalChoices(kind))
}

export async function previewSavingsSourceAction(link: GoalLink) {
  return savingsAction(() => getSavingsGoalSource(link))
}

export async function createSavingsGoalAction(input: CreateSavingsGoalInput) {
  return savingsAction(() => createSavingsGoal(input), true)
}

export async function editSavingsGoalAction(input: EditSavingsGoalInput) {
  return savingsAction(() => editSavingsGoal(input), true)
}

export async function closeSavingsGoalAction(id: string) {
  return savingsAction(() => closeSavingsGoal(id), true)
}

export async function saveSavingsAdjustmentAction(input: SavingsAdjustmentInput) {
  return savingsAction(() => recordSavingsAdjustment(input), true)
}

export async function getSavingsHistoryAction(id: string, page: number) {
  return savingsAction(() => getSavingsHistory(id, page))
}
