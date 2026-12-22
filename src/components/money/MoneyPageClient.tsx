'use client'

import { toast } from '@/components/ui/sonner'
import { RotateCcw, Users } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition, type ReactNode } from 'react'

import { voidMoneyAccountAction, voidMoneyPaymentAction } from '@/actions/money'
import { MoneyAccountDialog } from '@/components/money/MoneyAccountDialog'
import { MoneyPaymentAmountDialog } from '@/components/money/MoneyPaymentAmountDialog'
import { MoneyPaymentDialog } from '@/components/money/MoneyPaymentDialog'
import { MoneyPagination } from '@/components/money/MoneyPagination'
import { MoneyPersonBalances } from '@/components/money/MoneyPersonBalances'
import { MoneyRecordsTable } from '@/components/money/MoneyRecordsTable'
import { MoneyPageHeading } from '@/components/money/MoneyPageHeading'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { filterMoneyRecords, getMoneyPersonBalances, moneyKindLabel, moneyKinds, moneyRecordTab, moneyRelationId, summarizeMoneyAccounts, type MoneyRecordTab } from '@/lib/money-accounts'
import type { MoneyAccountView, MoneyDashboard, MoneyDirection, MoneyInvoiceOption, MoneyKind } from '@/lib/money-types'
import { formatMoney } from '@/lib/money'
import type { MoneyPayment, Product } from '@/payload-types'

const ALL = '__all__'
const PAGE_SIZE = 15

type VoidTarget = { kind: 'account'; view: MoneyAccountView } | { kind: 'payment'; payment: MoneyPayment } | null

export function MoneyPageClient({
  dashboard,
  dictionary,
  direction,
  invoices,
  initialInvoiceId,
  initialSearch,
  beforeFilters,
  locale,
  products,
  today,
}: {
  dashboard: MoneyDashboard
  dictionary: Dictionary
  direction: MoneyDirection
  invoices: MoneyInvoiceOption[]
  initialInvoiceId?: string
  initialSearch?: string
  beforeFilters?: ReactNode
  locale: Locale
  products: Product[]
  today: string
}) {
  const router = useRouter()
  const displayLocale = marketLocale(dashboard.market, locale)
  const [accountDialog, setAccountDialog] = useState<MoneyAccountView | null | undefined>(initialInvoiceId ? null : undefined)
  const [paymentDialog, setPaymentDialog] = useState<{ full: boolean; view: MoneyAccountView } | null>(null)
  const [paymentEdit, setPaymentEdit] = useState<{ payment: MoneyPayment; remainingMinor: number } | null>(null)
  const [search, setSearch] = useState(initialSearch || '')
  const [recordTab, setRecordTab] = useState<MoneyRecordTab>(() => {
    const linkedRecord = dashboard.accounts.find(({ account }) => account.recordNumber === initialSearch)
    return moneyRecordTab(linkedRecord?.derivedStatus ?? 'open')
  })
  const [openStatus, setOpenStatus] = useState<'open' | 'overdue' | typeof ALL>(ALL)
  const [kind, setKind] = useState<MoneyKind | typeof ALL>(ALL)
  const [person, setPerson] = useState(ALL)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [voidTarget, setVoidTarget] = useState<VoidTarget>(null)
  const [voidReason, setVoidReason] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const money = (value: number) => formatMoney(value, dashboard.market, displayLocale)
  const kinds = moneyKinds[direction]
  const recordTabs = [
    { value: 'open', label: dictionary.moneyStatusOpen },
    { value: 'paid', label: dictionary.moneyStatusPaid },
    { value: 'voided', label: dictionary.voided },
  ] as const
  const statusFilter = recordTab === 'open' && openStatus !== ALL ? openStatus : undefined
  const matches = useMemo(() => filterMoneyRecords(dashboard.accounts, dashboard.market, {
    from, to, search, kind: kind === ALL ? undefined : kind, status: statusFilter,
  }), [dashboard.accounts, dashboard.market, from, kind, search, statusFilter, to])
  const filtered = useMemo(() => person === ALL
    ? matches
    : matches.filter(({ account }) => moneyRelationId(account.person) === person), [matches, person])
  const summary = useMemo(() => summarizeMoneyAccounts(filtered), [filtered])
  const balances = useMemo(() => getMoneyPersonBalances(matches, dashboard.people), [matches, dashboard.people])
  const selectedPerson = dashboard.people.find(({ id }) => id === person)
  const tabRecords = filtered.filter(({ derivedStatus }) => moneyRecordTab(derivedStatus) === recordTab)
  const totalPages = Math.max(1, Math.ceil(tabRecords.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const visible = tabRecords.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  function selectPerson(id: string) {
    setPerson(id)
    setPage(1)
  }

  function reset() {
    setSearch(''); setOpenStatus(ALL); setKind(ALL); setPerson(ALL); setFrom(''); setTo(''); setPage(1)
  }

  function requestVoid(target: NonNullable<VoidTarget>) {
    setVoidTarget(target)
    setVoidReason('')
  }

  function submitVoid() {
    if (!voidTarget) return
    setError('')
    startTransition(async () => {
      const result = voidTarget.kind === 'account'
        ? await voidMoneyAccountAction(voidTarget.view.account.id, voidReason)
        : await voidMoneyPaymentAction(voidTarget.payment.id, voidReason)
      if (!result.ok) return setError(result.error)
      toast.success(dictionary.notifications.voided)
      setVoidTarget(null)
      setVoidReason('')
      router.refresh()
    })
  }

  return <div className="space-y-5">
    <MoneyPageHeading dictionary={dictionary} title={direction === 'owedToUs' ? dictionary.owedToUs : dictionary.weOwe}
      description={direction === 'owedToUs' ? dictionary.owedToUsDescription : dictionary.weOweDescription}
      navigation={
        <Button variant="outline" size="lg" nativeButton={false} render={<Link href="/people" />}>
          <Users aria-hidden="true" />
          {dictionary.managePeople}
        </Button>
      } actions={
        <Button variant="add" size="lg" onClick={() => setAccountDialog(null)}>
          {direction === 'owedToUs' ? dictionary.addOwedToUs : dictionary.addWeOwe}
        </Button>
      } />
    {beforeFilters}
    <section aria-label={dictionary.moneyFilters} className="space-y-2 rounded-xl bg-card p-4">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <Input type="search" aria-label={dictionary.searchMoneyRecords} className="lg:col-span-2" placeholder={dictionary.searchMoneyRecords} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} />
        <Select value={kind} onValueChange={(value) => { setKind(value || ALL); setPage(1) }}>
          <SelectTrigger aria-label={dictionary.type} className="w-full">
            <SelectValue>{kind === ALL ? dictionary.allMoneyTypes : moneyKindLabel(kind, dictionary)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{dictionary.allMoneyTypes}</SelectItem>
            {kinds.map((value) => <SelectItem key={value} value={value}>{moneyKindLabel(value, dictionary)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={person} onValueChange={(value) => selectPerson(value || ALL)}>
          <SelectTrigger aria-label={dictionary.person} className="w-full">
            <SelectValue>{selectedPerson?.name ?? dictionary.allPeople}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{dictionary.allPeople}</SelectItem>
            {dashboard.people.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input type="date" aria-label={dictionary.fromDate} value={from} onChange={(event) => { setFrom(event.target.value); setPage(1) }} />
        <Input type="date" aria-label={dictionary.toDate} value={to} onChange={(event) => { setTo(event.target.value); setPage(1) }} />
      </div>
      <Button size="sm" variant="outline" onClick={reset}><RotateCcw />{dictionary.resetFilters}</Button>
    </section>
    {selectedPerson && (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium">{dictionary.showingBalancesFor.replace('{person}', () => selectedPerson.name)}</p>
        <Button size="sm" variant="ghost" onClick={() => selectPerson(ALL)}>{dictionary.allPeople}</Button>
      </div>
    )}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        [dictionary.outstandingNow, money(summary.remainingMinor)],
        [dictionary.overdueNow, money(summary.overdueMinor)],
        [direction === 'owedToUs' ? dictionary.totalMoneyReceived : dictionary.totalMoneyPaid, money(summary.paidMinor)],
        [dictionary.openRecords, new Intl.NumberFormat(displayLocale).format(summary.openRecords)],
      ].map(([label, value]) => <Card key={label}><CardContent className="pt-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-xl font-semibold tabular-nums">{value}</p></CardContent></Card>)}
    </section>
    <MoneyPersonBalances
      balances={balances}
      dictionary={dictionary}
      displayLocale={displayLocale}
      money={money}
      selectedId={person}
      onSelect={(id) => { setRecordTab('open'); setOpenStatus(ALL); selectPerson(person === id ? ALL : id) }}
    />
    {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive" role="alert">{error}</p>}
    <Card id="money-record-history" className="scroll-mt-20">
      <Tabs value={recordTab} onValueChange={(value) => {
        const next = recordTabs.find((tab) => tab.value === value)
        if (next) {
          setRecordTab(next.value)
          setPage(1)
        }
      }}>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 py-4">
          <CardTitle>{dictionary.recordHistory}</CardTitle>
          <TabsList aria-label={dictionary.status}>
            {recordTabs.map(({ value, label }) => <TabsTrigger key={value} value={value}>{label}</TabsTrigger>)}
          </TabsList>
        </CardHeader>
        {recordTabs.map(({ value }) => (
          <TabsContent key={value} value={value}>
            {recordTab === value && (
              <CardContent className="space-y-4 p-0">
                {value === 'open' && (
                  <div className="px-4">
                    <Select value={openStatus} onValueChange={(status) => {
                      setOpenStatus(status === 'open' || status === 'overdue' ? status : ALL)
                      setPage(1)
                    }}>
                      <SelectTrigger aria-label={dictionary.status}>
                        <SelectValue>
                          {openStatus === 'overdue' ? dictionary.moneyStatusOverdue :
                            openStatus === 'open' ? dictionary.moneyStatusNotOverdue : dictionary.openRecords}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ALL}>{dictionary.openRecords}</SelectItem>
                        <SelectItem value="open">{dictionary.moneyStatusNotOverdue}</SelectItem>
                        <SelectItem value="overdue">{dictionary.moneyStatusOverdue}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <MoneyRecordsTable
                  records={visible}
                  dictionary={dictionary}
                  direction={direction}
                  market={dashboard.market}
                  locale={displayLocale}
                  money={money}
                  onEdit={setAccountDialog}
                  onPayment={(view, full) => setPaymentDialog({ view, full })}
                  onEditPayment={(payment, remainingMinor) => setPaymentEdit({ payment, remainingMinor })}
                  onVoidAccount={(view) => requestVoid({ kind: 'account', view })}
                  onVoidPayment={(payment) => requestVoid({ kind: 'payment', payment })}
                />
                {totalPages > 1 && <div className="px-4 pb-4">
                  <MoneyPagination dictionary={dictionary} page={currentPage} totalPages={totalPages} onPageChange={setPage} />
                </div>}
              </CardContent>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </Card>
    <MoneyAccountDialog accounts={dashboard.accounts} key={accountDialog === null ? `new-account-${initialInvoiceId || ''}` : `account-${accountDialog?.account.id || 'closed'}`} dictionary={dictionary} direction={direction} initialInvoiceId={initialInvoiceId} invoices={invoices} market={dashboard.market} onClose={() => setAccountDialog(undefined)} people={dashboard.people} products={products} today={today} view={accountDialog} />
    <MoneyPaymentDialog key={paymentDialog ? `${paymentDialog.view.account.id}:${paymentDialog.full}` : 'closed-payment'} dictionary={dictionary} full={paymentDialog?.full || false} market={dashboard.market} onClose={() => setPaymentDialog(null)} today={today} view={paymentDialog?.view || null} />
    {paymentEdit && <MoneyPaymentAmountDialog key={paymentEdit.payment.id} {...paymentEdit}
      dictionary={dictionary} market={dashboard.market} money={money} onClose={() => setPaymentEdit(null)}
      onSaved={() => { setPaymentEdit(null); router.refresh() }} />}
    <Dialog open={Boolean(voidTarget)} onOpenChange={(open) => !open && setVoidTarget(null)}>
      <ConfirmationDialog
        title={voidTarget?.kind === 'payment' ? dictionary.voidPayment : dictionary.voidMoneyRecord}
        description={voidTarget?.kind === 'payment' ? dictionary.voidPaymentWarning : dictionary.voidMoneyRecordWarning}
        cancelLabel={dictionary.cancel}
        confirmLabel={dictionary.void}
        confirmDisabled={pending || !voidReason.trim()}
        destructive
        onConfirm={submitVoid}
      >
        <div className="space-y-1.5">
          <Label htmlFor="void-money-reason">{dictionary.reason} *</Label>
          <Textarea id="void-money-reason" required maxLength={500} value={voidReason}
            onChange={(event) => setVoidReason(event.target.value)} />
        </div>
        {error && <p className="rounded-lg bg-destructive-muted p-3 text-sm text-destructive" role="alert">{error}</p>}
      </ConfirmationDialog>
    </Dialog>
  </div>
}
