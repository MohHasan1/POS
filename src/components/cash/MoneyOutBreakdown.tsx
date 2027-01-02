import type { ReactNode } from 'react'

import { SettingsSection } from '@/components/ui/settings-section'
import type { Dictionary } from '@/lib/localization'
import type { SalesPaymentsByAccount } from '@/lib/cash'
import type { MoneyOut } from '@/lib/money-out'

type Value = { label: string; value: number }

export function FinancialRows({ title, rows, money }: {
  title: string
  rows: Value[]
  money: (value: number) => ReactNode
}) {
  return (
    <section className="space-y-2 report-avoid-break">
      <h3 className="text-sm font-medium">{title}</h3>
      <dl className="space-y-1.5 text-sm">
        {rows.map(({ label, value }) => (
          <div className="flex flex-wrap justify-between gap-x-3" key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular-nums">{money(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function RegisterBreakdown({ register, withVat, dictionary, money }: {
  register: NonNullable<SalesPaymentsByAccount['register']>
  withVat: boolean
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.funding
  return <FinancialRows title={copy.cashHeading} money={money} rows={[
    { label: copy.cashOpening, value: register.opening.cashMinor },
    { label: withVat ? copy.cashReceived : dictionary.cashSummary.income, value: register.moneyIn.cashMinor },
    { label: withVat ? copy.cashSpent : dictionary.cashSummary.outflow, value: register.moneyOut.cashMinor },
    { label: withVat ? copy.netCash : copy.cashHeading, value: register.closing.cashMinor },
    { label: withVat ? copy.netBank : copy.bankBalance, value: register.closing.bankMinor },
  ]} />
}

export function MoneyOutBreakdown({ out, dictionary, money, print, children }: {
  out: MoneyOut
  dictionary: Dictionary
  money: (amount: number) => ReactNode
  print?: boolean
  children?: ReactNode
}) {
  const copy = dictionary.funding
  const cash = dictionary.cashSummary
  const sources = [
    { label: copy.registerAmount, value: out.registerMinor },
    { label: copy.bank, value: out.bankMinor },
    { label: copy.outside, value: out.outsideMinor },
  ].filter(({ value }) => value !== 0)
  const categories = [
    { label: copy.profitExpenses, value: out.profitExpensesMinor },
    { label: copy.otherExpenses, value: out.otherExpensesMinor },
    { label: copy.recordPayments, value: out.recordPaymentsMinor },
    { label: cash.stockPurchasesPaid, value: out.purchasesMinor },
    { label: cash.payrollPaid, value: out.payrollMinor },
    { label: cash.refundsPaid, value: out.refundsMinor },
    { label: copy.withdrawals, value: out.withdrawalsMinor },
    { label: cash.otherOut, value: out.otherMinor },
  ].filter(({ value }) => value !== 0)
  const transfers = [
    { label: copy.cashToBank, value: out.cashToBankMinor },
    { label: copy.bankToCash, value: out.bankToCashMinor },
    { label: copy.held, value: out.heldByOwnerMinor },
  ].filter(({ value }) => value !== 0)
  if (!sources.length && !categories.length && !transfers.length && !children) return null
  const details = (
    <div className="grid gap-5 sm:grid-cols-2 print:grid-cols-2">
      {sources.length > 0 && <FinancialRows title={copy.bySource} money={money} rows={sources} />}
      {categories.length > 0 && <FinancialRows title={copy.byCategory} money={money} rows={categories} />}
      {transfers.length > 0 && <FinancialRows title={copy.transfers} money={money} rows={transfers} />}
      {children}
    </div>
  )
  return print ? details : <SettingsSection title={children ? copy.details : copy.moneyOutDetails}>{details}</SettingsSection>
}
