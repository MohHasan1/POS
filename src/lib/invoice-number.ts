import { marketDateKey } from './calendar'
import { DEFAULT_MARKET, getDocumentMarket, type MarketProfile } from './market'

export type InvoiceSeries = 'INV' | 'PAST' | 'CN'

export type SaleNumberChange = {
  invoiceId: string
  originalNumber: string
  invoiceNumber: string
}

export const maxInvoiceNumberLength = 80

export function invoiceNumberPrefix(date: Date, profile: MarketProfile, series: InvoiceSeries = 'INV') {
  return `${series}-${marketDateKey(date, profile)}-`
}

export function nextInvoiceNumber(
  date: Date,
  previous?: string,
  profile: MarketProfile = DEFAULT_MARKET,
  series: InvoiceSeries = 'INV',
): string {
  const prefix = invoiceNumberPrefix(date, profile, series)
  const previousSequence = invoiceSequence(prefix, previous)
  return `${prefix}${String(previousSequence + 1).padStart(4, '0')}`
}

export function invoiceSequence(prefix: string, number?: string) {
  const suffix = number?.startsWith(prefix) ? number.slice(prefix.length) : ''
  return /^\d{1,12}$/.test(suffix) ? Number(suffix) : 0
}

// A unique, indexed key keeps list pages and navigation in the same order.
// The date printed in a corrected paper number may differ from its actual sale date.
export function invoiceHistoryOrder(invoice: {
  issuedAt: string
  invoiceNumber: string
  countryCode?: string | null
  timeZone?: string | null
}) {
  const day = marketDateKey(new Date(invoice.issuedAt), getDocumentMarket(invoice))
  const sequence = invoice.invoiceNumber.match(/(?:^|-)([0-9]{1,12})$/)?.[1] ?? '0'
  const series = invoice.invoiceNumber.startsWith('INV-') ? '2' : invoice.invoiceNumber.startsWith('PAST-') ? '1' : '0'
  return day + sequence.padStart(12, '0') + series + invoice.invoiceNumber
}
