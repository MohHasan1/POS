import { z } from 'zod'
import { maxMoneyMinor } from './money-ledger'

export const moneyRecordDetailsSchema = z.strictObject({
  title: z.string().trim().max(160),
  reference: z.string().trim().max(120),
  note: z.string().trim().max(500),
})

export type MoneyRecordDetails = z.input<typeof moneyRecordDetailsSchema>

export const moneyEntryEditSchema = z.strictObject({
  registerMinor: z.int().nonnegative().optional(),
  affectsProfit: z.boolean().optional(),
  countInMoneyOut: z.boolean().optional(),
  kind: z.enum(['opening', 'addition', 'payment']),
  accountId: z.uuid(),
  id: z.uuid(),
  expectedUpdatedAt: z.iso.datetime(),
  amountMinor: z.int().positive().max(maxMoneyMinor),
  description: z.string().trim().max(500),
})
