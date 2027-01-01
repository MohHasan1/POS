import Link from 'next/link'
import { notFound } from 'next/navigation'

import { StockPurchaseForm } from '@/components/stock/StockPurchaseForm'
import { PageHeader } from '@/components/layout/PageHeader'
import { getMoneyPeople } from '@/services/money'
import { getProducts } from '@/services/products'
import { getRestockPrices } from '@/services/stock-purchases'
import { chargeInputs } from '@/services/stock-charges'
import { PrintButton } from '@/components/invoices/PrintButton'
import { NavigationButtonLink, buttonVariants } from '@/components/ui/button'
import { ActionGroups } from '@/components/ui/action-groups'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate, todayDateInput } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { getDocumentMarket, marketLocale } from '@/lib/market'
import { moneyRecordHref, moneyRelationId } from '@/lib/money-accounts'
import { formatMoney } from '@/lib/money'
import { requirePosAccess } from '@/lib/require-pos-access'
import { purchaseLineTotal } from '@/lib/stock'
import { getShopSettings } from '@/services/settings'
import { getStockPurchase } from '@/services/stock'

export default async function PurchasePage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ edit?: string }>
}) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  await requirePosAccess(`/stock/purchases/${id}`)
  const [{ dictionary, locale }, purchase, settings] = await Promise.all([getDictionary(), getStockPurchase(id), getShopSettings()])
  if (!purchase) notFound()
  const { record, account, paid, remaining, charges } = purchase
  const invoiceId = typeof record.checkoutInvoice === 'string' ? record.checkoutInvoice : record.checkoutInvoice?.id
  const market = getDocumentMarket(record)
  const displayLocale = marketLocale(market, locale)
  const copy = dictionary.stock
  const money = (value: number) => formatMoney(value, market, displayLocale, true)
  const date = (value: string) => formatMarketDate(value, market, displayLocale)
  const details = dictionary.purchaseDetails
  const productNames = new Map(record.items.map((row) => [moneyRelationId(row.product), row.productName]))
  const fees = charges.reduce((sum, row) => sum + row.totalMinor, 0)
  if (query.edit === '1') {
    const [people, products] = await Promise.all([getMoneyPeople(true), getProducts(true)])
    const tracked = products.filter(({ trackStock }) => trackStock)
    const prices = await getRestockPrices(tracked)
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <PageHeader title={details.editPurchase} description={record.number}
          navigation={account && <NavigationButtonLink href={moneyRecordHref(account.id)}>{copy.payable}</NavigationButtonLink>} />
        <StockPurchaseForm dictionary={dictionary} market={market} people={people} prices={prices} products={tracked}
          today={todayDateInput(market)} edit={{ record, accountId: account?.id, charges: chargeInputs(record, charges) }} />
      </div>
    )
  }
  return (
    <div className="report-print mx-auto max-w-5xl space-y-4">
      <ActionGroups className="no-print justify-end" navigation={<>
        <NavigationButtonLink href="/stock/restock">{copy.restock}</NavigationButtonLink>
        <Link href="/stock" className={buttonVariants({ variant: 'outline' })}>{copy.title}</Link>
        <Link href="/stock/purchases" className={buttonVariants({ variant: 'outline' })}>{copy.purchases}</Link>
        {invoiceId && <Link href={`/invoices/${encodeURIComponent(invoiceId)}`} className={buttonVariants({ variant: 'outline' })}>{copy.linkedSale}</Link>}
        {account && <Link className={buttonVariants({ variant: 'outline' })} href={moneyRecordHref(account.id)}>{copy.payable}</Link>}
      </>} actions={<>
        <Link className={buttonVariants({ variant: 'outline' })} href={`/stock/purchases/${id}?edit=1`}>{details.editPurchase}</Link>
        <PrintButton label={copy.printPurchase} documentTitle={record.number} />
      </>} />
      <article className="space-y-5 rounded-xl bg-card p-5 shadow-sm sm:p-7 print:rounded-none print:p-0 print:shadow-none">
        <header className="flex flex-wrap justify-between gap-4 border-b pb-4">
          <div>
            <p className="text-sm text-muted-foreground">{settings.displayName || settings.sellerNameEnglish}</p>
            <h1 className="text-2xl font-semibold tracking-tight">{copy.purchase}</h1>
          </div>
            <div><p className="font-semibold">{record.number}</p><p className="text-sm">{date(record.supplierDate ?? record.postedAt)} · {market.currencyCode}</p></div>
        </header>
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          {record.supplierName && <div><dt className="text-muted-foreground">{copy.supplier}</dt><dd>{record.supplierName}</dd></div>}
          {record.reference && <div><dt className="text-muted-foreground">{copy.supplierReference}</dt><dd>{record.reference}</dd></div>}
          <div><dt className="text-muted-foreground">{copy.recordedOn}</dt><dd>{date(record.postedAt)}</dd></div>
        </dl>
        <Table>
          <TableHeader><TableRow>
            <TableHead>{dictionary.products}</TableHead><TableHead>{copy.unit}</TableHead><TableHead className="text-right">{dictionary.quantity}</TableHead>
            <TableHead className="text-right">{copy.pieces}</TableHead><TableHead className="text-right">{copy.unitPrice}</TableHead>
            <TableHead className="text-right">{dictionary.total}</TableHead>
            {fees > 0 && <TableHead className="text-right">{details.chargeShare}</TableHead>}
          </TableRow></TableHeader>
          <TableBody>{record.items.map((row) => (
            <TableRow key={row.id ?? row.productName + ':' + row.unitKey}>
              <TableCell>{row.productName}{row.sku && <span className="block text-xs text-muted-foreground">{row.sku}</span>}</TableCell>
              <TableCell>{row.unitName}</TableCell>
              <TableCell className="text-right tabular-nums">{row.quantity}</TableCell>
              <TableCell className="text-right tabular-nums">{row.quantity * row.piecesPerUnit}</TableCell>
              <TableCell className="text-right tabular-nums">{row.lineTotalMinor != null && row.quantity * row.unitPriceMinor !== row.lineTotalMinor && '≈ '}{money(row.unitPriceMinor)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(purchaseLineTotal(row))}</TableCell>
              {fees > 0 && <TableCell className="text-right tabular-nums">{money(row.chargeMinor ?? 0)}</TableCell>}
            </TableRow>
          ))}</TableBody>
        </Table>
        {!!charges.length && <section className="space-y-2 text-sm">
          <h2 className="font-semibold">{details.charges}</h2>
          {charges.map((row) => <div key={row.id} className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <Link className="hover:underline" href={`/expenses?expense=${row.id}#expense-history`}>{row.name}</Link>
              <span className="ml-2 text-xs text-muted-foreground">
                {row.chargeProduct ? productNames.get(moneyRelationId(row.chargeProduct)) : details.globalCharges}
              </span>
              <span className="ml-2 text-xs text-muted-foreground">
                {row.paymentStatus === 'paid' ? (row.paymentMethod === 'bank' ? dictionary.payment_bank_transfer : dictionary.payment_cash) : dictionary.unpaid}
                {row.paidAt && ' · ' + date(row.paidAt)}{row.excludeFromCash && ' · ' + dictionary.funding.pendingAmount}
              </span>
            </div>
            <span className="tabular-nums">{money(row.totalMinor)}</span>
          </div>)}
        </section>}
        <dl className="ml-auto grid max-w-md grid-cols-[1fr_auto] gap-x-5 gap-y-2 text-sm tabular-nums">
          <dt className="font-semibold">{details.goods}</dt><dd className="text-right font-semibold">{money(record.totalMinor)}</dd>
          {record.excludedVatMinor > 0 && <><dt>{copy.excludedVat}</dt><dd className="text-right">{money(record.excludedVatMinor)}</dd></>}
          {fees > 0 && <><dt>{details.charges}</dt><dd className="text-right">{money(fees)}</dd></>}
          <dt>{details.stockCost}</dt><dd className="text-right">{money(record.totalMinor - record.excludedVatMinor + fees)}</dd>
          <dt>{dictionary.amountPaid}{record.excludeFromCash && <span className="block text-xs text-muted-foreground">{dictionary.funding.pendingAmount}</span>}</dt><dd className="text-right">{money(paid)}</dd>
          {record.directPaymentAccount === 'cash' && record.registerMinor != null && record.registerMinor < paid && <>
            <dt>{dictionary.funding.registerAmount}</dt><dd className="text-right">{money(record.registerMinor)}</dd>
            <dt>{dictionary.funding.outside}</dt><dd className="text-right">{money(paid - record.registerMinor)}</dd>
          </>}
          <dt>{dictionary.amountRemaining}</dt><dd className="text-right">{money(remaining)}</dd>
        </dl>
        {record.note && <p className="whitespace-pre-wrap border-t pt-3 text-sm">{record.note}</p>}
      </article>
    </div>
  )
}
