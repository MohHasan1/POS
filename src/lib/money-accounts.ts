import { toMarketDateInput } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import type { InvoicePaymentSummary, MoneyAccountView, MoneyDerivedStatus, MoneyDirection, MoneyKind, MoneyPersonBalance, MoneySummary } from '@/lib/money-types'
import type { Invoice, MoneyAccount, MoneyPerson } from '@/payload-types'

export type InvoiceCollectionTotals = Pick<Invoice, 'totalMinor' | 'vatMinor'>

export function invoiceCollectionAmount({ totalMinor, vatMinor }: InvoiceCollectionTotals, excludeInvoiceVat = false) {
  return excludeInvoiceVat ? totalMinor - vatMinor : totalMinor
}

export function summarizeInvoicePayment(
  invoice: Pick<Invoice, 'totalMinor' | 'bankPending'>,
  account?: Pick<MoneyAccount, 'status' | 'originalAmountMinor' | 'personSnapshot'> | null,
  accountPaidMinor = 0,
  receiptMinor?: number,
): InvoicePaymentSummary {
  if (account?.status === 'confirmed') {
    const paidMinor = Math.min(account.originalAmountMinor, accountPaidMinor)
    const remainingMinor = account.originalAmountMinor - paidMinor
    return {
      paidMinor,
      personName: account.personSnapshot.name,
      remainingMinor,
      status: remainingMinor === 0 ? 'paid' : paidMinor > 0 ? 'partial' : 'unpaid',
    }
  }
  if (receiptMinor != null) {
    const paidMinor = Math.min(invoice.totalMinor, receiptMinor)
    const remainingMinor = invoice.totalMinor - paidMinor
    return { paidMinor, remainingMinor, status: remainingMinor === 0 ? 'paid' : paidMinor > 0 ? 'partial' : 'unpaid' }
  }
  // A void can restore a receipt posted before the invoice was linked to Money.
  if (account || invoice.bankPending) {
    return { paidMinor: 0, remainingMinor: account?.originalAmountMinor ?? invoice.totalMinor, status: 'unpaid' }
  }
  return { paidMinor: invoice.totalMinor, remainingMinor: 0, status: 'paid' }
}

export const moneyKinds = {
  owedToUs: ['unpaidInvoice', 'moneyLent', 'other'],
  weOwe: ['supplierCredit', 'pastTransaction', 'borrowedMoney', 'other'],
} satisfies Record<MoneyDirection, MoneyKind[]>

export function moneyKindLabel(kind: MoneyKind, dictionary: Dictionary) {
  return dictionary[kind === 'other' ? 'otherMoney' : kind]
}

export function supportsPayableProducts(direction: MoneyDirection, kind: MoneyKind) {
  return direction === 'weOwe' && (kind === 'supplierCredit' || kind === 'pastTransaction')
}

export type MoneyRecordTab = Exclude<MoneyDerivedStatus, 'overdue'>

export function moneyRecordTab(status: MoneyDerivedStatus): MoneyRecordTab {
  return status === 'overdue' ? 'open' : status
}

export function moneyRelationId(value: { id: string } | null | string | undefined) {
  return typeof value === 'string' ? value : value?.id
}

type MoneyRecordFilters = {
  from: string
  kind?: MoneyKind
  search: string
  status?: MoneyDerivedStatus
  to: string
}

export function filterMoneyRecords(accounts: MoneyAccountView[], market: MarketProfile, filters: MoneyRecordFilters) {
  const query = filters.search.trim().toLocaleLowerCase()
  return accounts.filter(({ account, derivedStatus }) => {
    if (filters.kind && account.kind !== filters.kind) return false
    if (filters.status && derivedStatus !== filters.status) return false
    if (filters.from || filters.to) {
      const date = toMarketDateInput(account.recordDate, market)
      if ((filters.from && date < filters.from) || (filters.to && date > filters.to)) return false
    }
    if (!query) return true
    const invoice = typeof account.invoice === 'string' ? undefined : account.invoice
    const purchase = typeof account.stockPurchase === 'string' ? undefined : account.stockPurchase
    return [
      account.recordNumber, account.personSnapshot.name, account.personSnapshot.phone,
      account.reference, invoice?.invoiceNumber, purchase?.number, purchase?.reference,
      ...(account.products ?? []).map(({ productSnapshot }) => productSnapshot.name),
      ...(purchase?.items ?? []).map(({ productName }) => productName),
    ].some((value) => value?.toLocaleLowerCase().includes(query))
  })
}

export function summarizeMoneyAccounts(accounts: MoneyAccountView[]): MoneySummary {
  const summary: MoneySummary = { openRecords: 0, overdueMinor: 0, paidMinor: 0, remainingMinor: 0 }
  for (const view of accounts) {
    if (view.derivedStatus === 'voided') continue
    summary.paidMinor += view.paidMinor
    summary.remainingMinor += view.remainingMinor
    if (view.remainingMinor > 0) summary.openRecords += 1
    if (view.derivedStatus === 'overdue') summary.overdueMinor += view.remainingMinor
  }
  return summary
}

export function getMoneyPersonBalances(accounts: MoneyAccountView[], people: MoneyPerson[]): MoneyPersonBalance[] {
  const peopleById = new Map(people.map((person) => [person.id, person]))
  const balances = new Map<string, MoneyPersonBalance>()
  for (const { account, derivedStatus, remainingMinor } of accounts) {
    if (derivedStatus === 'voided' || remainingMinor <= 0) continue
    const person = peopleById.get(moneyRelationId(account.person) ?? '')
    if (!person) continue
    const balance = balances.get(person.id) ?? { person, remainingMinor: 0, openRecords: 0 }
    balance.remainingMinor += remainingMinor
    balance.openRecords += 1
    balances.set(person.id, balance)
  }
  return [...balances.values()]
    .sort((a, b) => b.remainingMinor - a.remainingMinor || a.person.name.localeCompare(b.person.name))
}
