import { marketDateKey } from './calendar'
import { DEFAULT_MARKET, type MarketProfile } from './market'

export type InvoiceSeries = 'INV' | 'PAST' | 'CN'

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
  const previousSequence = previous?.startsWith(prefix)
    ? Number(previous.slice(prefix.length))
    : 0
  return `${prefix}${String(previousSequence + 1).padStart(4, '0')}`
}
