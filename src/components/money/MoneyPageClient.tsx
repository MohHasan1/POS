'use client'

import { ArrowLeft, Users } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useMemo, useState, type ReactNode } from 'react'

import { PageHeader } from '@/components/layout/PageHeader'
import { Button, NavigationButtonLink } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { SectionNavigation } from '@/components/ui/section-navigation'
import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import {
  filterMoneyRecords, getMoneyPersonPreviews, moneyKinds, moneyPersonHref,
  summarizeMoneyAccounts, type MoneyRecordFilters,
} from '@/lib/money-accounts'
import type { MoneyDashboard, MoneyDirection, MoneyInvoiceOption, MoneyRecordSummary } from '@/lib/money-types'
import type { MoneyPerson, Product } from '@/payload-types'
import { MoneyAccountDialog } from './MoneyAccountDialog'
import { MoneyFilters } from './MoneyFilters'
import { MoneyPageHeading } from './MoneyPageHeading'
import { MoneyPagination } from './MoneyPagination'
import { MoneyPaymentDialog } from './MoneyPaymentDialog'
import { MoneyPersonBalances } from './MoneyPersonBalances'
import { MoneyRecordsTable } from './MoneyRecordsTable'

const pageSize = 15

function readFilters(params: URLSearchParams, direction: MoneyDirection, profile?: MoneyPerson): MoneyRecordFilters {
  const status = params.get('status')
  return {
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    search: params.get('q') ?? '',
    kind: moneyKinds[direction].find((kind) => kind === params.get('kind')),
    status: status === 'outstanding' || status === 'open' || status === 'overdue' || status === 'paid' || status === 'voided'
      ? status : undefined,
    personId: profile?.id ?? params.get('person') ?? undefined,
  }
}

function useMoneyList(direction: MoneyDirection, profile?: MoneyPerson) {
  const searchParams = useSearchParams()
  const params = new URLSearchParams(searchParams)
  const overview = params.get('overview') ?? ''
  const page = Number(params.get('page'))
  function update(key: string, value: string) {
    const next = new URLSearchParams(window.location.search)
    if (key !== 'expanded') next.delete('expanded')
    if (key !== 'expanded' && key !== 'page') next.delete('page')
    if (value) next.set(key, value)
    else next.delete(key)
    replace(next)
  }

  function replace(next: URLSearchParams) {
    const query = next.toString()
    window.history.replaceState(null, '', window.location.pathname + (query ? '?' + query : ''))
  }

  function reset() {
    const next = new URLSearchParams()
    if (profile) {
      next.set('direction', direction)
      if (overview) next.set('overview', overview)
    }
    replace(next)
  }

  return { params, update, reset, overview, page: Number.isSafeInteger(page) && page > 0 ? page : 1 }
}

export function MoneyPageClient({
  dashboard, dictionary, direction, invoices, initialInvoiceId, beforeFilters, locale, products, profile, today,
}: {
  dashboard: MoneyDashboard<MoneyRecordSummary>
  dictionary: Dictionary
  direction: MoneyDirection
  invoices: MoneyInvoiceOption[]
  initialInvoiceId?: string
  beforeFilters?: ReactNode
  locale: Locale
  products: Product[]
  profile?: MoneyPerson
  today: string
}) {
  const displayLocale = marketLocale(dashboard.market, locale)
  const [accountDialog, setAccountDialog] = useState(Boolean(initialInvoiceId))
  const [splitOpen, setSplitOpen] = useState(false)
  const { params, update, reset, overview, page } = useMoneyList(direction, profile)
  const query = params.toString()
  const { records, people, summary } = useMemo(() => {
    const records = filterMoneyRecords(dashboard.accounts, dashboard.market, readFilters(new URLSearchParams(query), direction, profile))
    const people = profile ? [] : getMoneyPersonPreviews(records, dashboard.people, displayLocale)
    return { records, people, summary: summarizeMoneyAccounts(records) }
  }, [dashboard, query, direction, profile, displayLocale])
  const totalPages = Math.max(1, Math.ceil((profile ? records.length : people.length) / pageSize))
  const currentPage = Math.min(page, totalPages)
  const offset = (currentPage - 1) * pageSize
  const money = (value: number) => formatMoney(value, dashboard.market, displayLocale)
  const outstanding = profile ? dashboard.accounts.filter(({ remainingMinor }) => remainingMinor > 0) : []
  const overviewPath = direction === 'owedToUs' ? '/money/owed-to-us' : '/money/we-owe'
  const overviewHref = overview ? overviewPath + '?' + new URLSearchParams(overview) : overviewPath
  const createButton = !profile || profile.active ? (
    <Button variant="add" size="lg" onClick={() => setAccountDialog(true)}>
      {direction === 'owedToUs' ? dictionary.addOwedToUs : dictionary.addWeOwe}
    </Button>
  ) : undefined

  return (
    <div className="space-y-5">
      {profile ? <>
        <PageHeader title={profile.name} description={profile.phone}
          navigation={<NavigationButtonLink href={overviewHref}><ArrowLeft aria-hidden="true" />{dictionary[direction]}</NavigationButtonLink>}
          actions={<>
            {outstanding.length >= 2 && <Button size="lg" variant="outline" onClick={() => setSplitOpen(true)}>
              {direction === 'weOwe' ? dictionary.moneyLedger.split : dictionary.moneyLedger.splitReceived}
            </Button>}
            {createButton}
          </>} />
        <SectionNavigation label={dictionary.money} activeHref={moneyPersonHref(profile.id, direction, overview)}
          items={(['owedToUs', 'weOwe'] as const).map((key) => ({ href: moneyPersonHref(profile.id, key, overview), label: dictionary[key] }))} />
      </> : (
        <MoneyPageHeading dictionary={dictionary} title={dictionary[direction]}
          description={direction === 'owedToUs' ? dictionary.owedToUsDescription : dictionary.weOweDescription}
          navigation={<NavigationButtonLink size="lg" href="/people"><Users aria-hidden="true" />{dictionary.managePeople}</NavigationButtonLink>}
          actions={createButton} />
      )}
      {beforeFilters}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          [dictionary.outstandingNow, money(summary.remainingMinor)],
          [dictionary.overdueNow, money(summary.overdueMinor)],
          [direction === 'owedToUs' ? dictionary.totalMoneyReceived : dictionary.totalMoneyPaid, money(summary.paidMinor)],
          [dictionary.openRecords, new Intl.NumberFormat(displayLocale).format(summary.openRecords)],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
            </CardContent>
          </Card>
        ))}
      </section>
      <Card id="money-record-history" className="scroll-mt-20 overflow-hidden">
        <CardHeader className="gap-4 border-b p-4 sm:p-5">
          <CardTitle>{profile ? dictionary.moneyLedger.records : dictionary.balancesByPerson}</CardTitle>
          <MoneyFilters dictionary={dictionary} direction={direction} people={profile ? undefined : dashboard.people}
            params={params} onChange={update} onReset={reset} />
        </CardHeader>
        {profile ? (
          <MoneyRecordsTable records={records.slice(offset, offset + pageSize)} dictionary={dictionary}
            direction={direction} market={dashboard.market} locale={displayLocale} money={money} list={query} />
        ) : (
          <MoneyPersonBalances balances={people.slice(offset, offset + pageSize)} dictionary={dictionary}
            direction={direction} market={dashboard.market} locale={displayLocale} money={money}
            expanded={params.get('expanded') ?? ''} onExpand={(id) => update('expanded', id)} overview={query} />
        )}
        {totalPages > 1 && <div className="border-t p-4 sm:px-5">
          <MoneyPagination dictionary={dictionary} page={currentPage} totalPages={totalPages}
            onPageChange={(value) => update('page', value > 1 ? String(value) : '')} />
        </div>}
      </Card>

      {accountDialog && <MoneyAccountDialog accounts={dashboard.accounts} dictionary={dictionary} direction={direction}
        initialInvoiceId={initialInvoiceId} initialPersonId={profile?.id} invoices={invoices} market={dashboard.market}
        list={profile ? query : undefined} onClose={() => setAccountDialog(false)} people={dashboard.people}
        products={products} today={today} view={null} />}
      {splitOpen && profile && outstanding.length >= 2 && <MoneyPaymentDialog dictionary={dictionary} market={dashboard.market}
        onClose={() => setSplitOpen(false)} today={today} records={outstanding} person={profile} />}
    </div>
  )
}
