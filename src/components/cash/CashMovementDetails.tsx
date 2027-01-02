import Link from 'next/link'

import { cashMovementLabels } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import { moneyRecordHref } from '@/lib/money-accounts'
import type { CashReport } from '@/services/cash-report'

type Movement = CashReport['activity']['history'][number]

export function cashMovementTitle(row: Movement, dictionary: Dictionary) {
  const copy = dictionary.cashSummary
  if (row.kind === 'ownerPickup') return row.personalWithdrawal ? dictionary.funding.withdrawals : dictionary.funding.held
  if (row.kind === 'correction') return cashMovementLabels(copy).correction
  if (row.stockPurchasePayment) return copy.stockPurchasesPaid
  if (row.payment?.kind === 'expensesPaid') return copy.paidExpense
  if (row.payment?.kind === 'moneyPaidToPeople') return dictionary.funding.recordPayments
  return cashMovementLabels(copy)[row.kind]
}

export function CashMovementDetails({ row, dictionary, money }: {
  row: Movement
  dictionary: Dictionary
  money: (amount: number) => string
}) {
  const { payment } = row
  const purchaseId = payment?.purchaseId ?? (row.source?.startsWith('stockPurchase:') ? row.source.slice('stockPurchase:'.length) : undefined)
  const category = payment?.kind === 'expensesPaid'
    ? [payment.expenseName, payment.category, payment.affectsProfit ? dictionary.funding.affectsProfit : dictionary.funding.noProfit]
      .filter(Boolean).join(' · ')
    : payment?.kind === 'moneyPaidToPeople' || payment?.kind === 'stockPurchasesPaid'
      ? payment.affectsProfit && payment.profitExpenseMinor
        ? dictionary.funding.affectsProfit + ' · ' + money(payment.profitExpenseMinor)
        : dictionary.funding.noProfit
      : undefined
  if (!category && !payment?.recordId && !purchaseId && !payment?.note) return null
  return (
    <div className="max-w-sm space-y-0.5 text-xs text-muted-foreground print:text-[8pt] whitespace-normal wrap-anywhere">
      {category && <p>{category}</p>}
      {payment?.recordId && <Link className="text-primary underline underline-offset-4" target="_blank" rel="noopener noreferrer"
        href={moneyRecordHref(payment.recordId)}>{payment.recordNumber ?? dictionary.funding.recordPayments}</Link>}
      {purchaseId && <Link className="block text-primary underline underline-offset-4" target="_blank" rel="noopener noreferrer"
        href={'/stock/purchases/' + purchaseId}>{dictionary.cashSummary.stockPurchasesPaid}</Link>}
      {payment?.note && <p>{payment.note}</p>}
    </div>
  )
}
