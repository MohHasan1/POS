import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'

import { ReportPrintLink } from '@/components/reports/ReportPrintPreview'
import { Button, NavigationButtonLink } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { formatMarketDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatQuantity } from '@/lib/money'
import { moneyKindLabel, moneyPersonHref, moneyRecordHref, moneyRecordName, moneyRelationId } from '@/lib/money-accounts'
import type { MoneyRecordSummary } from '@/lib/money-types'
import { MoneyEntryActions } from './MoneyEntryActions'
import { MoneyRecordDetailsDialog } from './MoneyRecordDetailsDialog'
import { MoneyRecordStatus } from './MoneyRecordStatus'

export function MoneyRecordHeader({ view, dictionary, market, locale, money, onAdd, onPayment, onEdit, onVoid }: {
  view: MoneyRecordSummary
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  money: (value: number) => string
  onAdd: () => void
  onPayment: () => void
  onEdit?: () => void
  onVoid?: () => void
}) {
  const params = useSearchParams()
  const { account, derivedStatus, totalAddedMinor, paidMinor, remainingMinor } = view
  const { direction, personSnapshot, recordNumber, invoice, stockPurchase } = account
  const personId = moneyRelationId(account.person)
  const invoiceId = moneyRelationId(invoice)
  const purchaseId = moneyRelationId(stockPurchase)
  const name = moneyRecordName(account, dictionary)
  const copy = dictionary.moneyLedger
  const list = new URLSearchParams(params.get('list') ?? '')
  const backHref = personId && moneyPersonHref(personId, direction, list.get('overview') ?? '')
  const returnHref = backHref && list.get('direction') === direction
    ? `${backHref.split('?')[0]}?${list}` : backHref
  const overview = direction === 'owedToUs' ? '/money/owed-to-us' : '/money/we-owe'
  const paidLabel = direction === 'owedToUs' ? dictionary.totalMoneyReceived : dictionary.totalMoneyPaid
  const type = moneyKindLabel(account.kind, dictionary)
  return (
    <Card>
      <CardHeader className="gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <NavigationButtonLink href={returnHref ?? overview}>
            <ArrowLeft aria-hidden="true" />{returnHref ? copy.backToRecords : dictionary[direction]}
          </NavigationButtonLink>
          <div className="flex flex-wrap items-center gap-2">
            {invoiceId && <NavigationButtonLink href={`/invoices/${invoiceId}`}>
              {typeof invoice === 'object' ? invoice?.invoiceNumber : dictionary.invoices}
            </NavigationButtonLink>}
            {purchaseId && <NavigationButtonLink href={`/stock/purchases/${purchaseId}`}>
              {typeof stockPurchase === 'object' ? stockPurchase?.number : dictionary.stock.purchase}
            </NavigationButtonLink>}
            <ReportPrintLink href={moneyRecordHref(account.id) + '/print'} dictionary={dictionary} />
            <MoneyEntryActions dictionary={dictionary} label={recordNumber} onEdit={onEdit} onVoid={onVoid} />
          </div>
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="min-w-0 text-2xl font-semibold tracking-tight wrap-anywhere">
              {personSnapshot.name} · <span className="whitespace-pre-line">{name}</span>
            </h1>
            <MoneyRecordStatus status={derivedStatus} dictionary={dictionary} />
            {account.status === 'confirmed' && <MoneyRecordDetailsDialog account={account} dictionary={dictionary} />}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="font-medium tabular-nums">{recordNumber}</span>
            <Link href={overview} className="hover:underline">{dictionary[direction]}</Link>
            {type !== name && <span>{type}</span>}
            {personSnapshot.phone && <span>{personSnapshot.phone}</span>}
            {account.dueDate && <span>{copy.dueDate} {formatMarketDate(account.dueDate, market, locale)}</span>}
          </div>
          {account.reference && account.reference !== name && <p className="text-sm wrap-anywhere">{copy.reference} · {account.reference}</p>}
          {account.note && <p className="text-sm whitespace-pre-wrap wrap-anywhere">{account.note}</p>}
          {account.products?.map(({ id, productSnapshot, quantityMilliunits }) =>
            <p key={id} className="text-sm wrap-anywhere">{productSnapshot.name} × {formatQuantity(quantityMilliunits, locale)}</p>)}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 border-t p-4 sm:p-5">
        <dl className="grid gap-3 sm:grid-cols-3 sm:gap-0 sm:divide-x">
          {[
            [copy.totalAdded, money(totalAddedMinor)],
            [paidLabel, money(paidMinor)],
            [dictionary.amountRemaining, money(remainingMinor)],
          ].map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-2 sm:block sm:px-5 sm:first:pl-0 sm:last:pr-0">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-xl font-semibold tabular-nums sm:mt-1 sm:last:wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
        {account.status === 'confirmed' && <div className="flex flex-wrap items-center gap-2">
          <Button variant="add" size="lg" onClick={onAdd}>{copy.addAmount}</Button>
          {remainingMinor > 0 && <Button size="lg" onClick={onPayment}>{dictionary.recordPayment}</Button>}
        </div>}
      </CardContent>
    </Card>
  )
}
