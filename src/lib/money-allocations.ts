import type { MoneyRecordSummary } from './money-types'

export function oldestFirst(records: MoneyRecordSummary[]) {
  return [...records].sort(({ account: a }, { account: b }) =>
    a.recordDate.localeCompare(b.recordDate) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export function allocatePayment(
  records: MoneyRecordSummary[],
  total: number,
  amounts: Record<string, number | null>,
) {
  let available = total - Object.values(amounts).reduce<number>((sum, value) => sum + (value ?? 0), 0)
  return records.map(({ account, remainingMinor }) => {
    const manual = amounts[account.id]
    const amountMinor = manual === undefined ? Math.max(0, Math.min(available, remainingMinor)) : manual ?? 0
    if (manual === undefined) available -= amountMinor
    return { accountId: account.id, amountMinor, valid: manual !== null && amountMinor <= remainingMinor }
  })
}
