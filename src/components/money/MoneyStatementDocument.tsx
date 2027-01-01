import { ProfessionalReportLayout, ProfessionalReportMetrics } from '@/components/reports/ProfessionalReportLayout'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { dateInputToISOString, formatMarketDate } from '@/lib/calendar'
import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale, type MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { moneyRecordName } from '@/lib/money-accounts'
import type { MoneyStatement } from '@/lib/money-statement'
import type { MoneyLedgerRow } from '@/lib/money-types'
import type { MoneyAccount } from '@/payload-types'

export function MoneyStatementDocument({ account, statement, dictionary, locale, report }: {
  account: MoneyAccount
  statement: MoneyStatement
  dictionary: Dictionary
  locale: Locale
  report: { businessName: string; generatedAt: string; market: MarketProfile }
}) {
  const { market } = report
  const { options, entries, openingMinor, closingMinor, paidMinor, addedMinor, creditMinor, hasCredits } = statement
  const { from, to, includeNotes, includeVoided } = options
  const copy = dictionary.moneyLedger
  const displayLocale = marketLocale(market, locale)
  const money = (amount: number) => formatMoney(amount, market, displayLocale)
  const date = (value: string) => formatMarketDate(value, market, displayLocale)
  const dateLabel = (value: string) => date(dateInputToISOString(value, market))
  const name = moneyRecordName(account, dictionary, includeNotes)
  const received = account.direction === 'owedToUs'
  const paidLabel = received ? copy.received : dictionary.amountPaid
  const invoiceNumber = typeof account.invoice === 'object' ? account.invoice?.invoiceNumber : undefined
  const purchaseNumber = typeof account.stockPurchase === 'object' ? account.stockPurchase?.number : undefined
  const identity = [account.personSnapshot.name, name, account.recordNumber, invoiceNumber, purchaseNumber]
  const metrics: [string, string][] = [
    [copy.openingBalance, money(openingMinor)],
    [copy.totalAdded, money(addedMinor)],
    [received ? dictionary.totalMoneyReceived : dictionary.totalMoneyPaid, money(paidMinor)],
  ]
  if (hasCredits) metrics.push([copy.creditAdjustments, money(creditMinor)])
  metrics.push([copy.closingBalance, money(closingMinor)])

  return (
    <ProfessionalReportLayout dictionary={dictionary} displayLocale={displayLocale} report={report}
      title={copy.statement} periodLabel={dictionary[account.direction]}
      rangeLabel={from === to ? dateLabel(from) : `${dateLabel(from)} – ${dateLabel(to)}`}
      headerDetail={Array.from(new Set(identity.filter(Boolean))).join(' · ')}
      headerNote={account.status === 'voided' ? dictionary.voided : undefined}>
      <section className="space-y-2 report-avoid-break">
        <ProfessionalReportMetrics title={dictionary.reportSummary} items={metrics} columns={metrics.length} />
        {includeNotes && account.reference && account.reference !== name && (
          <p className="text-sm wrap-anywhere">{copy.reference} · {account.reference}</p>
        )}
        {includeNotes && account.note && <p className="text-sm whitespace-pre-wrap wrap-anywhere">{account.note}</p>}
        {includeVoided && <p className="text-xs text-muted-foreground">{copy.voidedHelp}</p>}
      </section>
      <section className="professional-report-section">
        <h2 className="mb-2 text-base font-bold">{dictionary.recordHistory}</h2>
        {!entries.length ? <p>{copy.emptyRange}</p> : (
          <Table className="report-detail-table" aria-label={dictionary.recordHistory}>
            <TableHeader><TableRow>
              <TableHead className="w-[6%]">#</TableHead>
              <TableHead className="w-[16%]">{dictionary.date}</TableHead>
              <TableHead className="w-[33%]">{copy.description}</TableHead>
              <TableHead className="text-right">{copy.added}</TableHead>
              <TableHead className="text-right">{paidLabel}</TableHead>
              <TableHead className="text-right">{copy.balance}</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {entries.map(({ row, number, voided, added, paid }) => (
                <TableRow key={row.id} className="tabular-nums">
                  <TableCell>{number.toLocaleString(displayLocale)}</TableCell>
                  <TableCell>{date(row.date)}</TableCell>
                  <TableCell>
                    <div className="whitespace-pre-wrap">
                      <StatementEntryDescription row={row} dictionary={dictionary} includeNotes={includeNotes} money={money} />
                    </div>
                    {voided && <p className="mt-1 font-semibold">{dictionary.voided}
                      {includeNotes && row.voidReason && ` · ${row.voidReason}`}
                    </p>}
                  </TableCell>
                  <TableCell className="text-right">{added == null ? '—' : voided ? <s>{money(added)}</s> : money(added)}</TableCell>
                  <TableCell className="text-right">{paid == null ? '—' : voided ? <s>{money(paid)}</s> : money(paid)}</TableCell>
                  <TableCell className="text-right font-semibold">{money(row.balanceMinor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </ProfessionalReportLayout>
  )
}

function StatementEntryDescription({ row, dictionary, includeNotes, money }: {
  row: MoneyLedgerRow
  dictionary: Dictionary
  includeNotes: boolean
  money: (amount: number) => string
}) {
  const copy = dictionary.moneyLedger
  if (row.kind === 'opening') return <>{copy.opening}</>
  if (row.kind === 'credit') return <>{dictionary.invoiceCredit.title} · {row.number} · {money(row.adjustmentMinor)}</>
  if (row.kind === 'addition') {
    const { stockPurchase, description } = row.addition
    const number = typeof stockPurchase === 'object' ? stockPurchase?.number : undefined
    if (!includeNotes) return <>{copy.added}</>
    return <>{number && !description.startsWith(number) && <p>{number}</p>}{description}</>
  }
  const { payment } = row
  return (
    <>
      {dictionary[`payment_${payment.paymentMethod}`]}{payment.paymentGroupId && ` · ${copy.splitPayment}`}
      {includeNotes && payment.paymentMethod === 'cash' && payment.registerMinor != null && payment.registerMinor < payment.amountMinor &&
        <p>{dictionary.funding.registerAmount} {money(payment.registerMinor)} · {dictionary.funding.outside} {money(payment.amountMinor - payment.registerMinor)}</p>}
      {includeNotes && payment.note && <p className="whitespace-pre-wrap">{payment.note}</p>}
      {includeNotes && payment.reference && <p className="whitespace-pre-wrap">{copy.reference} · {payment.reference}</p>}
    </>
  )
}
