import { z } from 'zod'

import { dateInputToISOString, shiftCalendarDate } from './calendar'
import type { MarketProfile } from './market'

type QueryValue = string | string[]
export type InvoiceHistorySort = 'number' | 'date'
export type InvoiceHistoryParams = { q?: QueryValue; page?: QueryValue; from?: QueryValue; to?: QueryValue; sort?: QueryValue }
export type InvoiceHistoryFilter = { search: string; page: number; from?: string; to?: string; sort: InvoiceHistorySort }
export type InvoiceDateBounds = { start: string; end: string }

function first(value?: QueryValue) {
  return Array.isArray(value) ? value[0] : value
}

function calendarDate(value?: QueryValue) {
  const date = z.iso.date().safeParse(first(value)).data
  return date && date >= '0100-01-01' && date < '9999-12-31' ? date : undefined
}

export function invoiceHistoryQuery(params: InvoiceHistoryParams): InvoiceHistoryFilter {
  const search = first(params.q)?.trim() ?? ''
  const requested = Number(first(params.page))
  const page = Number.isSafeInteger(requested) && requested > 0 && requested <= 100_000 ? requested : 1
  const sort = first(params.sort) === 'number' ? 'number' : 'date'
  const start = calendarDate(params.from)
  const end = calendarDate(params.to)
  const from = start ?? end
  if (!from) return { search, page, sort }
  return { search, page, sort, from, to: end && end >= from ? end : from }
}

export function invoiceDateBounds({ from, to }: InvoiceHistoryFilter, market: MarketProfile): InvoiceDateBounds | undefined {
  if (!from) return
  return {
    start: dateInputToISOString(from, market),
    end: dateInputToISOString(shiftCalendarDate(to ?? from, 1), market),
  }
}

export function invoiceHistoryHref({ search, page, from, to, sort }: InvoiceHistoryFilter, invoiceId?: string) {
  const path = invoiceId ? `/invoices/${encodeURIComponent(invoiceId)}` : '/invoices'
  const query = new URLSearchParams()
  if (search) query.set('q', search)
  if (from) query.set('from', from)
  if (to && to !== from) query.set('to', to)
  if (sort === 'number') query.set('sort', sort)
  if (page > 1) query.set('page', String(page))
  return query.size ? `${path}?${query}` : path
}
