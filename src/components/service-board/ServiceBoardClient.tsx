'use client'

import { ArrowLeft, ArrowRight, Eye, EyeOff, Plus, RefreshCw, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  type CSSProperties,
  type SubmitEvent,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from 'react'

import {
  addServiceBoardColumnAction,
  createServiceBoardProductAction,
  createServiceBoardSaleAction,
  moveServiceBoardColumnAction,
  removeServiceBoardColumnAction,
} from '@/actions/service-board'
import { EmployeeSelector } from '@/components/employees/EmployeeSelector'
import { useCanRefreshPos } from '@/components/access/PosAccessBoundary'
import { createSaleSettlementDraft, SaleSettlementPanel, saleSettlementInput } from '@/components/money/SaleSettlementPanel'
import { CashAccountSelector } from '@/components/cash/CashAccountSelector'
import type { CashAccount } from '@/lib/cash'
import { ProductForm } from '@/components/products/ProductForm'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { Dictionary, Locale } from '@/lib/localization'
import { formatMarketDate, formatMarketDateTime } from '@/lib/calendar'
import { localizedName, marketLocale, normalizedTranslations } from '@/lib/market'
import { decimalToMinor, formatMoney, formatQuantity, minorToDecimal } from '@/lib/money'
import type { EmployeeSummary, ProductSummary } from '@/lib/pos-types'
import { buildServiceCardAccents, type ServiceCardAccent } from '@/lib/service-board-colors'
import type {
  SalesPeriodMetric,
  ServiceBoardCard,
  ServiceBoardView,
} from '@/lib/service-board-types'
import { cn } from '@/lib/utils'
import { calculateLine } from '@/lib/vat'
import { stockShortages, stockUnits } from '@/lib/stock'
import { stockPricePerUnit, stockUnitLabel, type StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'
import { StockSaleWarning } from '@/components/stock/StockSaleWarning'
import type { MoneyPerson } from '@/payload-types'

type SaleRow = {
  id: string
  price: string
  productId: string
  quantity: string
  unitKey?: string
}

function localizedProductName(product: ProductSummary) {
  return product.nameEnglish
}

function secondaryProductName(
  product: ProductSummary,
  language: ServiceBoardView['secondaryLanguage'],
) {
  return localizedName(
    normalizedTranslations(product.translations, {
      ar: product.nameArabic,
      bn: product.nameBangla,
    }),
    language,
  )
}

function paymentStatusLabel(status: ServiceBoardCard['paymentStatus'], dictionary: Dictionary) {
  if (status === 'partial') return dictionary.paymentStatusPartial
  if (status === 'unpaid') return dictionary.paymentStatusUnpaid
  return dictionary.paymentStatusPaid
}

function ServiceCard({
  accent,
  card,
  dictionary,
  locale,
  view,
}: {
  accent: ServiceCardAccent
  card: ServiceBoardCard
  dictionary: Dictionary
  locale: Locale
  view: Pick<ServiceBoardView, 'market'>
}) {
  const dateLocale = marketLocale(view.market, locale)

  return (
    <article
      className="space-y-3 rounded-lg border bg-[var(--service-card-bg)] p-3 shadow-sm dark:bg-[var(--service-card-bg-dark)]"
      style={
        {
          '--service-card-bg': accent.light,
          '--service-card-bg-dark': accent.dark,
        } as CSSProperties
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">
            {card.customerName || card.externalReference || card.invoiceNumber}
          </p>
          {card.customerName && (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {card.externalReference || card.invoiceNumber}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Badge variant="outline" className="bg-background/70 tabular-nums">×{formatQuantity(card.quantityMilliunits, dateLocale)}{card.stockUnitName && ' ' + card.stockUnitName}</Badge>
          <Badge
            variant={card.paymentStatus === 'unpaid' ? 'destructive' : 'secondary'}
            className={card.paymentStatus === 'partial' ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100' : card.paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100' : undefined}
          >
            {card.creditNoteId ? dictionary.invoiceCredit.title : paymentStatusLabel(card.paymentStatus, dictionary)}
          </Badge>
        </div>
      </div>
      <dl className="space-y-1 text-xs">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{dictionary.date}</dt>
          <dd className="text-right tabular-nums">
            {card.issuedAtPrecision === 'dateOnly'
              ? formatMarketDate(card.issuedAt, view.market, dateLocale)
              : formatMarketDateTime(card.issuedAt, view.market, dateLocale)}
          </dd>
        </div>
        {card.remainingMinor > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{dictionary.amountRemaining}</dt>
            <dd className="font-semibold tabular-nums">{formatMoney(card.remainingMinor, view.market, dateLocale)}</dd>
          </div>
        )}
        {card.customerPhone && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{dictionary.mobile}</dt>
            <dd className="text-right" dir="auto">
              {card.customerPhone}
            </dd>
          </div>
        )}
        {card.employeeName && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{dictionary.employee}</dt>
            <dd className="truncate text-right font-medium">{card.employeeName}</dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{dictionary.total}</dt>
          <dd className="font-semibold tabular-nums">
            {formatMoney(card.totalMinor, view.market, dateLocale)}
          </dd>
        </div>
      </dl>
      {card.note && <p className="line-clamp-2 text-xs text-muted-foreground">{card.note}</p>}
      <Link
        href={card.creditNoteId ? `/credit-notes/${card.creditNoteId}` : `/invoices/${card.invoiceId}`}
        className={cn(
          buttonVariants({ size: 'sm', variant: 'outline' }),
          'w-full border-0 bg-zinc-800 text-zinc-50 hover:bg-zinc-700 hover:text-white dark:bg-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-600 dark:hover:text-white',
        )}
      >
        {card.creditNoteId ? dictionary.invoiceCredit.title : card.entrySource === 'paperBackfill'
          ? dictionary.viewHistoricalRecord
          : dictionary.viewPrintInvoice}
      </Link>
    </article>
  )
}

function CreateServiceDialog({
  autoTranslateProducts,
  defaultPriceIncludesVat,
  dictionary,
  onOpenChange,
  open,
  view,
  stockUnitDefinitions,
}: {
  autoTranslateProducts: boolean
  defaultPriceIncludesVat: boolean
  dictionary: Dictionary
  onOpenChange: (open: boolean) => void
  open: boolean
  view: ServiceBoardView
  stockUnitDefinitions: StockUnitDefinitionSummary[]
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{dictionary.createNewService}</DialogTitle>
          <DialogDescription>{dictionary.productDescription}</DialogDescription>
        </DialogHeader>
        <ProductForm
          createAction={createServiceBoardProductAction}
          defaultPriceIncludesVat={defaultPriceIncludesVat}
          dictionary={dictionary}
          market={view.market}
          secondaryLanguage={view.secondaryLanguage}
          autoTranslateProducts={autoTranslateProducts}
          onDone={() => onOpenChange(false)}
          product={null}
          stockUnitDefinitions={stockUnitDefinitions}
        />
      </DialogContent>
    </Dialog>
  )
}

export function ServiceBoardClient({
  allProducts,
  autoTranslateProducts,
  defaultEmployeeId,
  defaultPriceIncludesVat,
  dictionary,
  employees,
  locale,
  people,
  selectedDate,
  settingsReady,
  todayDate,
  view,
  salesThroughDate,
  stockUnitDefinitions,
}: {
  allProducts: ProductSummary[]
  autoTranslateProducts: boolean
  defaultEmployeeId?: string
  defaultPriceIncludesVat: boolean
  dictionary: Dictionary
  employees: EmployeeSummary[]
  locale: Locale
  people: MoneyPerson[]
  selectedDate: string
  settingsReady: boolean
  todayDate: string
  view: ServiceBoardView
  salesThroughDate: SalesPeriodMetric
  stockUnitDefinitions: StockUnitDefinitionSummary[]
}) {
  const router = useRouter()
  const [manageOpen, setManageOpen] = useState(false)
  const [createServiceOpen, setCreateServiceOpen] = useState(false)
  const [saleOpen, setSaleOpen] = useState(false)
  const [cashAccount, setCashAccount] = useState<CashAccount>('cash')
  const [bankPending, setBankPending] = useState(false)
  const [showSalesThroughDate, setShowSalesThroughDate] = useState(false)
  const [saleRows, setSaleRows] = useState<SaleRow[]>([])
  const [employeeId, setEmployeeId] = useState<string | null>(defaultEmployeeId || null)
  const [idempotencyKey, setIdempotencyKey] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [settlement, setSettlement] = useState(() => createSaleSettlementDraft(todayDate))
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [pending, startTransition] = useTransition()
  const [refreshPending, startRefreshTransition] = useTransition()
  const selectedIds = useMemo(
    () => new Set(view.columns.map(({ product }) => product.id)),
    [view.columns],
  )
  const cardAccents = useMemo(
    () =>
      buildServiceCardAccents(
        view.columns.flatMap(({ cards }) => cards.map(({ invoiceId }) => invoiceId)),
      ),
    [view.columns],
  )
  const availableProducts = allProducts.filter((product) => !selectedIds.has(product.id))
  const visibleProducts = view.columns.map(({ product }) => product)
  const dateLocale = marketLocale(view.market, locale)
  const anyDialogOpen = manageOpen || createServiceOpen || saleOpen
  const viewingToday = selectedDate === todayDate

  const canRefreshPos = useCanRefreshPos()
  useEffect(() => {
    if (anyDialogOpen) return
    const interval = window.setInterval(() => {
      if (document.hidden || !canRefreshPos()) return
      startRefreshTransition(() => router.refresh())
    }, 30_000)
    return () => window.clearInterval(interval)
  }, [anyDialogOpen, canRefreshPos, router])

  function runColumnAction(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError('')
    setMessage('')
    startTransition(async () => {
      const result = await action()
      if (!result.ok) {
        setError(result.error || 'Unable to update Service Board.')
        return
      }
      router.refresh()
    })
  }

  function openSale(product: ProductSummary) {
    const unit = stockUnits(product).find(({ sell }) => sell)
    setEmployeeId(defaultEmployeeId || null)
    setSaleRows([
      {
        id: crypto.randomUUID(),
        price: minorToDecimal(unit?.priceMinor ?? product.priceMinor, view.market),
        productId: product.id,
        quantity: '1',
        unitKey: product.trackStock ? unit?.key : undefined,
      },
    ])
    setIdempotencyKey(crypto.randomUUID())
    setCustomerName('')
    setCustomerPhone('')
    setSettlement(createSaleSettlementDraft(todayDate))
    setCashAccount('cash')
    setBankPending(false)
    setError('')
    setMessage('')
    setSaleOpen(true)
  }

  function addSaleRow(productId: string | null) {
    if (!productId) return
    const product = visibleProducts.find((candidate) => candidate.id === productId)
    if (!product) return
    const unit = stockUnits(product).find(({ key, sell }) =>
      sell && !saleRows.some((row) => row.productId === productId && row.unitKey === (product.trackStock ? key : undefined)))
    if (!unit) return
    const row = {
      id: crypto.randomUUID(), price: minorToDecimal(unit.priceMinor, view.market), productId, quantity: '1',
      unitKey: product.trackStock ? unit.key : undefined,
    }
    setSaleRows((rows) => [
      ...rows, row,
    ])
  }

  function updateSaleRow(id: string, changes: Partial<SaleRow>) {
    setSaleRows((rows) =>
      rows.map((row) => (row.id === id ? { ...row, ...changes } : row)),
    )
  }

  function submitSale(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const items = saleRows.map((row) => ({
      productId: row.productId,
      stockUnitKey: row.unitKey,
      quantityMilliunits: Math.round(Number(row.quantity) * 1000),
      unitPriceMinor: decimalToMinor(row.price, view.market),
    }))

    if (
      items.some(
        (item) =>
          item.unitPriceMinor === null ||
          !Number.isSafeInteger(item.quantityMilliunits) ||
          item.quantityMilliunits <= 0,
      )
    ) {
      setError('Enter a valid price and quantity for every service.')
      return
    }

    const parsedSettlement = saleSettlementInput(
      settlement,
      saleTotals,
      view.market,
      dictionary,
    )
    if (parsedSettlement.error) {
      setError(parsedSettlement.error)
      return
    }

    setError('')
    startTransition(async () => {
      const result = await createServiceBoardSaleAction({
        cashAccount: !parsedSettlement.settlement ? cashAccount : undefined,
        bankPending: !parsedSettlement.settlement && cashAccount === 'bank' && bankPending,
        customerName,
        customerPhone,
        customerPersonId: settlement.personId || undefined,
        employeeId,
        idempotencyKey,
        items: items.map((item) => ({
          productId: item.productId,
          stockUnitKey: item.stockUnitKey,
          quantityMilliunits: item.quantityMilliunits,
          unitPriceMinor: item.unitPriceMinor!,
        })),
        note: String(formData.get('note') || ''),
        settlement: parsedSettlement.settlement,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setSaleOpen(false)
      setMessage(dictionary.serviceBoardCreated)
      router.refresh()
    })
  }

  const remainingSaleProducts = visibleProducts.filter(
    (product) => stockUnits(product).some(({ key, sell }) =>
      sell && !saleRows.some((row) => row.productId === product.id && row.unitKey === (product.trackStock ? key : undefined))),
  )
  const shortages = stockShortages(visibleProducts, saleRows.map((row) => {
    const product = visibleProducts.find(({ id }) => id === row.productId)
    const unit = product && stockUnits(product).find(({ key }) => key === row.unitKey)
    return { productId: row.productId, quantityMilliunits: Number(row.quantity) * 1_000, piecesPerUnit: unit?.pieces }
  }))
  const saleTotals = saleRows.reduce((totals, row) => {
    const product = visibleProducts.find((candidate) => candidate.id === row.productId)
    const unitPriceMinor = decimalToMinor(row.price, view.market)
    const quantityMilliunits = Math.round(Number(row.quantity) * 1_000)
    if (
      !product ||
      unitPriceMinor === null ||
      !Number.isSafeInteger(quantityMilliunits) ||
      quantityMilliunits <= 0
    ) {
      return totals
    }
    const line = calculateLine({
      priceIncludesVat: view.market.taxMode === 'none' ? false : product.priceIncludesVat,
      quantityMilliunits,
      unitPriceMinor,
      vatCategory: view.market.taxMode === 'none' ? 'exempt' : product.vatCategory,
    })
    return { totalMinor: totals.totalMinor + line.totalMinor, vatMinor: totals.vatMinor + line.vatMinor }
  }, { totalMinor: 0, vatMinor: 0 })
  const saleTotalMinor = saleTotals.totalMinor
  const popular = view.summary.mostPopularService
  const popularName = popular?.nameEnglish || '—'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setManageOpen(true)}>
            <Plus aria-hidden="true" />
            {view.columns.length === 0 ? dictionary.addServices : dictionary.manageColumns}
          </Button>
          <Button
            variant="ghost"
            disabled={refreshPending}
            onClick={() => startRefreshTransition(() => router.refresh())}
          >
            <RefreshCw className={refreshPending ? 'animate-spin' : ''} aria-hidden="true" />
            {dictionary.refreshBoard}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="service-board-date" className="text-sm text-muted-foreground">
            {dictionary.boardDate}
          </Label>
          <Input
            id="service-board-date"
            className="w-auto bg-background"
            type="date"
            value={selectedDate}
            onChange={(event) => {
              const nextDate = event.target.value
              if (!nextDate) return
              router.push(
                nextDate === todayDate ? '/service-board' : `/service-board?date=${nextDate}`,
              )
            }}
          />
          {!viewingToday && (
            <Button type="button" variant="outline" onClick={() => router.push('/service-board')}>
              {dictionary.returnToToday}
            </Button>
          )}
        </div>
        {message && (
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400" role="status">
            {message}
          </p>
        )}
      </div>

      {!viewingToday && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
          {dictionary.historicalBoardViewOnly}
        </p>
      )}

      {error && !saleOpen && (
        <p
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          role="alert"
        >
          {error}
        </p>
      )}

      <section className="space-y-3" aria-label={dictionary.salesDashboard}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            [
              view.summary.creditsMinor ? dictionary.invoiceCredit.afterCredits : dictionary.allSalesForDay,
              formatMoney(view.summary.allSalesTodayMinor, view.market, dateLocale),
            ],
            [
              dictionary.visibleServiceRevenue,
              formatMoney(view.summary.visibleServiceRevenueMinor, view.market, dateLocale),
            ],
            [
              dictionary.visitsForDay,
              new Intl.NumberFormat(dateLocale).format(view.summary.distinctVisits),
            ],
            [dictionary.mostPopularService, popularName],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border bg-card p-4 shadow-sm">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <p className="mt-2 truncate text-xl font-semibold tabular-nums">{value}</p>
            </div>
          ))}
          <div className="relative rounded-lg border bg-card p-4 shadow-sm">
            <p className="pr-6 text-xs font-medium text-muted-foreground">
              {dictionary.salesThroughSelectedDate}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="absolute top-2.5 right-2.5 text-muted-foreground"
              aria-controls="service-board-sales-through-date"
              aria-label={showSalesThroughDate ? dictionary.hideSalesOverview : dictionary.showSalesOverview}
              onClick={() => setShowSalesThroughDate((visible) => !visible)}
            >
              {showSalesThroughDate ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </Button>
            <p id="service-board-sales-through-date" className="mt-2 truncate text-xl font-semibold tabular-nums">
              {showSalesThroughDate ? formatMoney(salesThroughDate.totalMinor, view.market, dateLocale) : (
                <>
                  <span aria-hidden="true">******</span>
                  <span className="sr-only">{dictionary.salesValueHidden}</span>
                </>
              )}
            </p>
          </div>
        </div>

        {view.summary.creditsMinor ? <p className="text-xs text-muted-foreground">
          {dictionary.invoiceCredit.beforeCredits} · {formatMoney(view.summary.allSalesTodayMinor + view.summary.creditsMinor, view.market, dateLocale)}
          {' · '}{dictionary.invoiceCredit.credits} · {formatMoney(view.summary.creditsMinor, view.market, dateLocale)}
        </p> : null}

        <div className={cn('grid gap-3', view.summary.refundsPaidMinor ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
          {[
            [
              dictionary.invoiceMoneyToReceive,
              formatMoney(view.summary.moneyToReceiveMinor, view.market, dateLocale),
            ],
            [
              dictionary.moneyReceivedForDay,
              formatMoney(view.summary.moneyReceivedMinor, view.market, dateLocale),
            ],
            ...(view.summary.refundsPaidMinor ? [[dictionary.cashSummary.refundsPaid,
              formatMoney(view.summary.refundsPaidMinor, view.market, dateLocale)]] : []),
          ].map(([label, value]) => (
            <div
              key={label}
              className="rounded-lg bg-amber-50/80 p-4 shadow-sm dark:bg-amber-950/25"
            >
              <p className="text-xs font-medium text-amber-900/75 dark:text-amber-100/75">
                {label}
              </p>
              <p className="mt-2 truncate text-xl font-semibold tabular-nums">{value}</p>
            </div>
          ))}
        </div>
      </section>

      {!settingsReady && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          <Link href="/business" className="font-medium underline">
            {dictionary.completeBusinessBeforeSale}
          </Link>
        </p>
      )}

      {view.columns.length === 0 ? (
        <section className="rounded-xl border border-dashed bg-card p-10 text-center">
          <h2 className="text-lg font-semibold">{dictionary.noServiceColumns}</h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
            {dictionary.noServiceColumnsDescription}
          </p>
          <Button className="mt-5" onClick={() => setManageOpen(true)}>
            <Plus aria-hidden="true" />
            {dictionary.addServices}
          </Button>
        </section>
      ) : (
        <section className="overflow-x-auto pb-3">
          <div
            className={cn('grid min-w-full items-start gap-3', view.columns.length > 6 && 'w-max')}
            style={{
              gridTemplateColumns:
                view.columns.length <= 6
                  ? `repeat(${view.columns.length}, minmax(0, 1fr))`
                  : `repeat(${view.columns.length}, 14rem)`,
            }}
          >
            {view.columns.map(({ cards, product, summary }, index) => {
              return (
                <div key={product.id} className="min-w-0 space-y-2">
                  <div className="rounded-lg bg-violet-50/80 px-3 py-2 shadow-sm dark:bg-indigo-900/55">
                    <p className="text-[0.6875rem] font-medium text-muted-foreground">
                      {dictionary.serviceTotalForDay}
                    </p>
                    <div className="mt-1 flex items-end justify-between gap-2">
                      <p className="min-w-0 truncate text-base font-semibold tabular-nums">
                        {formatMoney(summary.todayRevenueMinor, view.market, dateLocale)}
                      </p>
                      <p className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {dictionary.unitsSold.replace(
                          '{quantity}',
                          formatQuantity(summary.todayQuantityMilliunits, dateLocale),
                        )}
                      </p>
                    </div>
                  </div>
                  <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
                    <header className="space-y-3 border-b border-violet-300/70 bg-violet-200/90 p-3 dark:border-border dark:bg-muted">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <h2 className="truncate font-semibold">
                            {localizedProductName(product)}
                          </h2>
                          <p
                            className="mt-0.5 truncate text-left text-xs text-muted-foreground"
                            dir="auto"
                          >
                            {secondaryProductName(product, view.secondaryLanguage)}
                          </p>
                          <p className="mt-1 text-sm font-medium tabular-nums">
                            {formatMoney(product.priceMinor, view.market, dateLocale)}
                          </p>
                        </div>
                        <div className="flex gap-1">
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            disabled={pending || index === 0}
                            aria-label={dictionary.moveColumnLeft}
                            title={dictionary.moveColumnLeft}
                            onClick={() =>
                              runColumnAction(() =>
                                moveServiceBoardColumnAction(product.id, 'left'),
                              )
                            }
                          >
                            <ArrowLeft />
                          </Button>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            disabled={pending || index === view.columns.length - 1}
                            aria-label={dictionary.moveColumnRight}
                            title={dictionary.moveColumnRight}
                            onClick={() =>
                              runColumnAction(() =>
                                moveServiceBoardColumnAction(product.id, 'right'),
                              )
                            }
                          >
                            <ArrowRight />
                          </Button>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            disabled={pending}
                            aria-label={dictionary.hideColumn}
                            title={dictionary.hideColumn}
                            onClick={() =>
                              runColumnAction(() => removeServiceBoardColumnAction(product.id))
                            }
                          >
                            <EyeOff />
                          </Button>
                        </div>
                      </div>
                      <Button
                        className="w-full border-0 bg-emerald-500 text-white hover:bg-emerald-600 dark:bg-emerald-200 dark:text-emerald-950 dark:hover:bg-emerald-100"
                        disabled={!settingsReady || !viewingToday}
                        onClick={() => openSale(product)}
                      >
                        <Plus aria-hidden="true" />
                        {dictionary.addSale}
                      </Button>
                    </header>
                    <div className="max-h-[calc(100dvh-23rem)] min-h-40 space-y-3 overflow-y-auto p-3">
                      {cards.map((card, cardIndex) => (
                        <ServiceCard
                          key={`${card.invoiceId}:${card.productId}:${cardIndex}`}
                          accent={cardAccents.get(card.invoiceId)!}
                          card={card}
                          dictionary={dictionary}
                          locale={locale}
                          view={view}
                        />
                      ))}
                      {cards.length === 0 && (
                        <p className="py-8 text-center text-sm text-muted-foreground">
                          {dictionary.noSalesToday}
                        </p>
                      )}
                    </div>
                  </section>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <Dialog open={manageOpen} onOpenChange={setManageOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{dictionary.manageColumns}</DialogTitle>
            <DialogDescription>{dictionary.noServiceColumnsDescription}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[55vh] space-y-2 overflow-y-auto">
            <p className="text-xs font-medium text-muted-foreground">
              {dictionary.selectExistingService}
            </p>
            {availableProducts.map((product) => (
              <div key={product.id} className="flex items-center gap-3 rounded-lg border p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{localizedProductName(product)}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatMoney(product.priceMinor, view.market, dateLocale)}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="success"
                  disabled={pending}
                  onClick={() => runColumnAction(() => addServiceBoardColumnAction(product.id))}
                >
                  <Plus />
                  {dictionary.addService}
                </Button>
              </div>
            ))}
            {availableProducts.length === 0 && (
              <p className="rounded-lg bg-muted p-4 text-center text-sm text-muted-foreground">
                {dictionary.noProducts}
              </p>
            )}
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="cancel" onClick={() => setManageOpen(false)}>
              {dictionary.cancel}
            </Button>
            <Button
              type="button"
              variant="success"
              onClick={() => {
                setManageOpen(false)
                setCreateServiceOpen(true)
              }}
            >
              <Plus />
              {dictionary.createNewService}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CreateServiceDialog
        autoTranslateProducts={autoTranslateProducts}
        defaultPriceIncludesVat={defaultPriceIncludesVat}
        dictionary={dictionary}
        open={createServiceOpen}
        onOpenChange={setCreateServiceOpen}
        view={view}
        stockUnitDefinitions={stockUnitDefinitions}
      />

      <Dialog
        open={saleOpen}
        onOpenChange={(open) => {
          setSaleOpen(open)
          if (!open) setError('')
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{dictionary.addSale}</DialogTitle>
            <DialogDescription>{dictionary.serviceBoardDescription}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitSale} className="space-y-4">
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">{dictionary.services}</h3>
              {saleRows.map((row) => {
                const product = visibleProducts.find((candidate) => candidate.id === row.productId)!
                const units = product.trackStock ? stockUnits(product).filter(({ key, sell }) =>
                  sell && !saleRows.some((other) => other.id !== row.id && other.productId === row.productId && other.unitKey === key)) : []
                const selectedUnit = units.find(({ key }) => key === row.unitKey)
                const unitItems = units.map((unit) => ({
                  value: unit.key,
                  label: `${stockUnitLabel(unit.name, unit.pieces, dictionary.stock.pieces)} · ${formatMoney(unit.priceMinor, view.market, dateLocale)}`,
                }))
                return (
                  <div
                    key={row.id}
                    className="grid items-end gap-2 rounded-lg bg-muted/40 p-3 sm:grid-cols-[1fr_140px_110px_auto]"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{localizedProductName(product)}</p>
                      <p className="text-xs text-muted-foreground" dir="rtl">
                        {secondaryProductName(product, view.secondaryLanguage)}
                      </p>
                      {!!units.length && (
                        <Select items={unitItems} value={row.unitKey} onValueChange={(key) => {
                          const unit = units.find((candidate) => candidate.key === key)
                          if (unit) updateSaleRow(row.id, { unitKey: unit.key, price: minorToDecimal(unit.priceMinor, view.market) })
                        }}>
                          <SelectTrigger aria-label={dictionary.stock.unit} className="mt-1 w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>{unitItems.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                        </Select>
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`sale-price-${row.id}`}>
                        {selectedUnit ? stockPricePerUnit(dictionary.price, selectedUnit.name, dictionary) : dictionary.price}
                      </Label>
                      <Input
                        id={`sale-price-${row.id}`}
                        inputMode="decimal"
                        value={row.price}
                        onChange={(event) =>
                          updateSaleRow(row.id, { price: event.target.value })
                        }
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`sale-quantity-${row.id}`}>{dictionary.quantity}</Label>
                      <Input
                        id={`sale-quantity-${row.id}`}
                        inputMode={product.trackStock ? 'numeric' : 'decimal'}
                        value={row.quantity}
                        onChange={(event) => {
                          if ((product.trackStock ? /^\d*$/ : /^\d*(?:\.\d{0,3})?$/).test(event.target.value)) {
                            updateSaleRow(row.id, { quantity: event.target.value })
                          }
                        }}
                        required
                      />
                    </div>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      disabled={saleRows.length === 1}
                      aria-label={dictionary.removeService}
                      title={dictionary.removeService}
                      onClick={() =>
                        setSaleRows((rows) =>
                          rows.filter((candidate) => candidate.id !== row.id),
                        )
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                )
              })}

              {remainingSaleProducts.length > 0 && (
                <Select value={null} onValueChange={addSaleRow}>
                  <SelectTrigger className="w-full bg-background">
                    <SelectValue>{dictionary.selectService}</SelectValue>
                  </SelectTrigger>
                  <SelectContent align="start">
                    {remainingSaleProducts.map((product) => (
                      <SelectItem key={product.id} value={product.id}>
                        {localizedProductName(product)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <div className="flex items-center justify-between rounded-lg bg-primary/10 px-4 py-3">
                <span className="font-medium">{dictionary.total}</span>
                <strong className="text-lg tabular-nums">
                  {formatMoney(saleTotalMinor, view.market, dateLocale)}
                </strong>
              </div>
            </section>

            <EmployeeSelector
              dictionary={dictionary}
              employees={employees}
              onValueChange={setEmployeeId}
              value={employeeId}
            />
            <StockSaleWarning dictionary={dictionary} products={shortages} />

            {!settlement.enabled && saleTotalMinor > 0 && (
              <CashAccountSelector dictionary={dictionary} value={cashAccount} onChange={setCashAccount}
                bankPending={bankPending} onBankPending={setBankPending} />
            )}
            <SaleSettlementPanel
              cashAndBankOnly
              dictionary={dictionary}
              idPrefix="service-board-settlement"
              market={view.market}
              people={people}
              showOptionalPerson
              today={todayDate}
              totals={saleTotals}
              value={settlement}
              onChange={setSettlement}
              onPersonSelected={(person) => {
                setCustomerName(person.name)
                setCustomerPhone(person.phone || '')
              }}
            />

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">{dictionary.customerInformation}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input name="customerName" maxLength={160} placeholder={dictionary.customerName} value={customerName} onChange={(event) => setCustomerName(event.target.value)} />
                <Input name="customerPhone" maxLength={40} placeholder={dictionary.customerPhone} value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} />
                <Textarea
                  className="sm:col-span-2"
                  name="note"
                  maxLength={500}
                  rows={2}
                  placeholder={dictionary.serviceNote}
                />
              </div>
            </section>

            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            <DialogFooter className="mx-0 mb-0 px-0 pb-0">
              <Button type="button" variant="cancel" onClick={() => setSaleOpen(false)}>
                {dictionary.cancel}
              </Button>
              <Button type="submit" variant="success" disabled={pending || !settingsReady}>
                {pending ? dictionary.creatingSale : dictionary.createSale}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
