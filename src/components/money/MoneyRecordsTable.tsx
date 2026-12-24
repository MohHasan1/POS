import { ChevronRight } from 'lucide-react'
import Link from 'next/link'

import { Table, TableEmpty, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { moneyRecordHref, moneyRecordName } from '@/lib/money-accounts'
import type { MoneyRecordSummary, MoneyDirection } from '@/lib/money-types'
import { MoneyRecordStatus } from './MoneyRecordStatus'

type RecordsTableProps = {
  records: MoneyRecordSummary[]
  dictionary: Dictionary
  direction: MoneyDirection
  market: MarketProfile
  locale: string
  money: (amount: number) => string
  list?: string
  preview?: boolean
}

export function MoneyRecordsTable({ records, dictionary, direction, market, locale, money, preview, list }: RecordsTableProps) {
  const copy = dictionary.moneyLedger
  const paid = direction === 'owedToUs' ? copy.received : dictionary.amountPaid
  const date = (value: string) => formatMarketDate(value, market, locale)
  return (
    <Table aria-label={copy.records} className="max-md:block">
      <TableHeader className="max-md:sr-only">
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead className="px-4">{copy.records}</TableHead>
          <TableHead>{dictionary.date}</TableHead>
          <TableHead>{dictionary.status}</TableHead>
          {!preview && <>
            <TableHead className="text-right">{copy.totalAdded}</TableHead>
            <TableHead className="text-right">{paid}</TableHead>
          </>}
          <TableHead className="px-4 text-right">{dictionary.amountRemaining}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="max-md:block">
        {records.map(({ account, derivedStatus, paidMinor, remainingMinor, totalAddedMinor }) => {
          const title = moneyRecordName(account, dictionary)
          const identity = <>
            <span className="block font-medium whitespace-pre-line wrap-anywhere">{title}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{account.recordNumber}</span>
          </>
          return (
            <TableRow key={account.id} className="max-md:grid max-md:grid-cols-3 max-md:px-3 max-md:py-2">
              <TableCell className="whitespace-normal md:max-w-72 md:px-4 md:py-3 max-md:col-span-2">
                {preview ? identity : (
                  <Link href={moneyRecordHref(account.id, list)}
                    className="inline-flex max-w-full items-center gap-2 rounded text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                    <span className="min-w-0">{identity}</span>
                    <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
                  </Link>
                )}
              </TableCell>
              <TableCell className="max-md:col-span-2 max-md:row-start-2 max-md:text-xs max-md:text-muted-foreground">
                {date(account.recordDate)}
                {account.dueDate && <span className="mt-0.5 block text-xs text-muted-foreground">
                  {copy.dueDate} {date(account.dueDate)}
                </span>}
              </TableCell>
              <TableCell className="max-md:col-start-3 max-md:row-start-1 max-md:text-right">
                <MoneyRecordStatus status={derivedStatus} dictionary={dictionary} />
              </TableCell>
              {!preview && <>
                <TableCell className="text-right tabular-nums max-md:row-start-3 max-md:text-left max-md:whitespace-normal">
                  <span className="block text-xs text-muted-foreground md:hidden">{copy.totalAdded}</span>
                  {money(totalAddedMinor)}
                </TableCell>
                <TableCell className="text-right tabular-nums max-md:row-start-3 max-md:text-center max-md:whitespace-normal">
                  <span className="block text-xs text-muted-foreground md:hidden">{paid}</span>
                  {money(paidMinor)}
                </TableCell>
              </>}
              <TableCell className="px-4 text-right font-semibold tabular-nums max-md:col-start-3 max-md:px-2 max-md:whitespace-normal">
                <span className="block text-xs font-normal text-muted-foreground md:hidden">{dictionary.amountRemaining}</span>
                {money(remainingMinor)}
              </TableCell>
            </TableRow>
          )
        })}
        {records.length === 0 && <TableEmpty colSpan={preview ? 4 : 6}>{dictionary.noMoneyRecords}</TableEmpty>}
      </TableBody>
    </Table>
  )
}
