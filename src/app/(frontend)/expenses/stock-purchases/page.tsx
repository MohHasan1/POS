import type { Metadata } from 'next'
import Link from 'next/link'
import { PackagePlus } from 'lucide-react'

import { ExpensesNavigation } from '@/components/expenses/ExpensesNavigation'
import { StockPagination } from '@/components/stock/StockNavigation'
import { StockPaymentsTable } from '@/components/stock/StockPaymentsTable'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { todayDateInput } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { requirePosAccess } from '@/lib/require-pos-access'
import { stockHref, stockPaymentDate, stockQuery } from '@/lib/stock-query'
import { getMarketContext } from '@/services/settings'
import { getDailyStockPayments } from '@/services/stock-payments'

const path = '/expenses/stock-purchases'
const pageSize = 20

export const metadata: Metadata = { title: 'Stock Purchases' }

export default async function StockPurchaseExpensesPage({ searchParams }: { searchParams: Promise<{ date?: string; q?: string; page?: string }> }) {
  const params = await searchParams
  await requirePosAccess(path, params)
  const filter = stockQuery(params)
  const [{ dictionary, locale }, { profile: market }] = await Promise.all([getDictionary(), getMarketContext()])
  const today = todayDateInput(market)
  const date = stockPaymentDate(params.date, today)
  const payments = await getDailyStockPayments(market, date)
  const search = filter.search.toLocaleLowerCase()
  const matches = payments.filter((payment) => !search ||
    [payment.purchaseNumber, payment.supplier, payment.reference, payment.purchaseReference]
      .some((value) => value?.toLocaleLowerCase().includes(search)))
  const total = matches.reduce((sum, payment) => sum + payment.amountMinor, 0)
  const totalPages = Math.max(1, Math.ceil(matches.length / pageSize))
  const page = Math.min(filter.page, totalPages)
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{dictionary.stock.expensePurchases}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{dictionary.stock.expensePurchasesHint}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/stock/purchases" className={buttonVariants({ variant: 'outline' })}>{dictionary.stock.purchases}</Link>
          <Link href="/stock/restock" className={buttonVariants({ variant: 'success' })}><PackagePlus />{dictionary.stock.restock}</Link>
        </div>
      </header>
      <ExpensesNavigation active="stock" dictionary={dictionary} />
      <form action={path} key={date + ':' + filter.search} className="flex flex-wrap items-end gap-2">
        <Label className="grid gap-1.5">{dictionary.paymentDate}
          <Input name="date" type="date" defaultValue={date} max={today} required />
        </Label>
        <Input name="q" type="search" aria-label={dictionary.stock.searchPayments}
          placeholder={dictionary.stock.searchPayments} defaultValue={filter.search} maxLength={120} className="max-w-sm" />
        <Button type="submit">{dictionary.cashSummary.apply}</Button>
        {(date !== today || search) && <Link href={path} className={buttonVariants({ variant: 'ghost' })}>{dictionary.resetFilters}</Link>}
      </form>
      <Card className="w-fit">
        <CardContent className="px-4 py-3">
          <p className="text-xs text-muted-foreground">{dictionary.cashSummary.stockPurchasesPaid}</p>
          <p className="text-xl font-semibold tabular-nums">{formatMoney(total, market, marketLocale(market, locale))}</p>
        </CardContent>
      </Card>
      <StockPaymentsTable payments={matches.slice((page - 1) * pageSize, page * pageSize)} dictionary={dictionary} locale={locale} market={market} />
      <StockPagination dictionary={dictionary} page={page} total={totalPages} href={(nextPage) => stockHref(path, { ...filter, date, page: nextPage })} />
    </div>
  )
}
