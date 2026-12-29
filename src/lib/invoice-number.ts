import { marketDateKey } from './calendar'
import { DEFAULT_MARKET, type MarketProfile } from './market'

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
