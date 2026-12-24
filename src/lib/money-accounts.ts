import { toMarketDateInput } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import type { InvoicePaymentSummary, MoneyRecordSummary, MoneyDerivedStatus, MoneyDirection, MoneyKind, MoneyPersonPreview, MoneySummary } from '@/lib/money-types'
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

export function moneyRecordName(account: MoneyAccount, dictionary: Dictionary) {
  const invoice = typeof account.invoice === 'object' ? account.invoice : undefined
  const purchase = typeof account.stockPurchase === 'object' ? account.stockPurchase : undefined
  return account.title || invoice?.invoiceNumber || purchase?.number || account.reference || moneyKindLabel(account.kind, dictionary)
}

export function isLoan(kind: MoneyKind) {
  return kind === 'moneyLent' || kind === 'borrowedMoney'
}

export function moneyRecordHref(id: string, list = '') {
  const path = `/money/records/${encodeURIComponent(id)}`
  return list ? `${path}?list=${encodeURIComponent(list)}` : path
}

export function moneyPersonHref(id: string, direction: MoneyDirection = 'owedToUs', overview = '') {
  const query = new URLSearchParams({ direction })
  if (overview) query.set('overview', overview)
  return `/money/people/${encodeURIComponent(id)}?${query}`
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

export type MoneyRecordFilters = {
  from: string
  kind?: MoneyKind
  search: string
  status?: MoneyDerivedStatus | 'outstanding'
  personId?: string
  to: string
}

export function filterMoneyRecords(accounts: MoneyRecordSummary[], market: MarketProfile, filters: MoneyRecordFilters) {
  const query = filters.search.trim().toLocaleLowerCase()
  return accounts.filter(({ account, derivedStatus }) => {
    if (filters.kind && account.kind !== filters.kind) return false
    if (filters.personId && moneyRelationId(account.person) !== filters.personId) return false
    if (filters.status === 'outstanding' && moneyRecordTab(derivedStatus) !== 'open') return false
    if (filters.status && filters.status !== 'outstanding' && derivedStatus !== filters.status) return false
    if (filters.from || filters.to) {
      const date = toMarketDateInput(account.recordDate, market)
      if ((filters.from && date < filters.from) || (filters.to && date > filters.to)) return false
    }
    if (!query) return true
    const invoice = typeof account.invoice === 'string' ? undefined : account.invoice
    const purchase = typeof account.stockPurchase === 'string' ? undefined : account.stockPurchase
    const person = typeof account.person === 'object' ? account.person : undefined
    return [
      person?.name, person?.phone,
      account.title, account.recordNumber, account.personSnapshot.name, account.personSnapshot.phone,
      account.reference, invoice?.invoiceNumber, purchase?.number, purchase?.reference,
      ...(account.products ?? []).map(({ productSnapshot }) => productSnapshot.name),
      ...(purchase?.items ?? []).map(({ productName }) => productName),
    ].some((value) => value?.toLocaleLowerCase().includes(query))
  })
}

export function summarizeMoneyAccounts(accounts: MoneyRecordSummary[]): MoneySummary {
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

export function getMoneyPersonPreviews(accounts: MoneyRecordSummary[], people: MoneyPerson[], locale: string): MoneyPersonPreview[] {
  const byPerson = new Map<string, MoneyRecordSummary[]>()
  for (const view of accounts) {
    const id = moneyRelationId(view.account.person)
    if (!id) continue
    if (!byPerson.has(id)) byPerson.set(id, [])
    byPerson.get(id)!.push(view)
  }
  const byName = new Intl.Collator(locale, { sensitivity: 'base' })
  const previews: MoneyPersonPreview[] = []
  for (const person of people) {
    const records = byPerson.get(person.id)
    if (!records) continue
    const { openRecords, remainingMinor } = summarizeMoneyAccounts(records)
    records.sort((a, b) => Number(b.remainingMinor > 0) - Number(a.remainingMinor > 0) ||
      b.account.recordDate.localeCompare(a.account.recordDate) ||
      b.account.createdAt.localeCompare(a.account.createdAt) || b.account.id.localeCompare(a.account.id))
    previews.push({ person, openRecords, remainingMinor, records: records.slice(0, 3) })
  }
  return previews.sort((a, b) => byName.compare(a.person.name, b.person.name) || a.person.id.localeCompare(b.person.id))
}
