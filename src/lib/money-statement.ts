import { z } from 'zod'

import type { MoneyAccount } from '@/payload-types'
import { toMarketDateInput } from './calendar'
import type { MarketProfile } from './market'
import { isVoidedMoneyRow, moneyLedgerAmounts } from './money-ledger'
import type { MoneyLedgerRow } from './money-types'

export type StatementOptions = {
  from: string
  to: string
  includeNotes: boolean
  includeVoided: boolean
}

export function validStatementRange({ from, to }: Pick<StatementOptions, 'from' | 'to'>) {
  const date = z.iso.date()
  return date.safeParse(from).success && date.safeParse(to).success && from <= to
}

export function buildMoneyStatement(rows: readonly MoneyLedgerRow[], status: MoneyAccount['status'],
  market: MarketProfile, options: StatementOptions) {
  if (!validStatementRange(options)) return null
  const entries: { row: MoneyLedgerRow; number: number; voided: boolean; added?: number; paid?: number }[] = []
  let openingMinor = 0
  let closingMinor = 0
  let addedMinor = 0
  let paidMinor = 0
  let creditMinor = 0
  let hasCredits = false

  // Use the full ledger's balances, including entries before the requested dates.
  for (const [index, row] of rows.entries()) {
    const day = toMarketDateInput(row.date, market)
    if (day > options.to) continue
    const voided = isVoidedMoneyRow(row, status)
    if (voided && !options.includeVoided) continue
    closingMinor = row.balanceMinor
    if (day < options.from) {
      openingMinor = row.balanceMinor
      continue
    }
    const amounts = moneyLedgerAmounts(row)
    entries.push({ row, number: index + 1, voided, ...amounts })
    if (voided) continue
    addedMinor += amounts.added ?? 0
    paidMinor += amounts.paid ?? 0
    if (row.kind === 'credit') {
      hasCredits = true
      creditMinor += row.adjustmentMinor
    }
  }
  return { entries, openingMinor, closingMinor, addedMinor, paidMinor, creditMinor, hasCredits, options }
}

export type MoneyStatement = NonNullable<ReturnType<typeof buildMoneyStatement>>
