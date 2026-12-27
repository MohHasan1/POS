import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import { moneyPersonHref } from '@/lib/money-accounts'
import type { MoneyDirection, MoneyPersonBalance } from '@/lib/money-types'
import { MoneyListRow } from './MoneyListRow'

export function MoneyPersonBalances({ balances, dictionary, locale, money, direction, offset, overview }: {
  balances: MoneyPersonBalance[]
  dictionary: Dictionary
  locale: string
  money: (value: number) => string
  direction: MoneyDirection
  offset: number
  overview: string
}) {
  const count = new Intl.NumberFormat(locale)
  return (
    <Table aria-label={dictionary.balancesByPerson} className="max-md:block">
      <TableHeader className="max-md:sr-only">
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead className="pl-4">#</TableHead>
          <TableHead>{dictionary.person}</TableHead>
          <TableHead className="text-right">{dictionary.openRecords}</TableHead>
          <TableHead className="px-4 text-right">{dictionary.amountRemaining}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="max-md:block">
        {balances.map(({ person, openRecords, remainingMinor }, index) => (
          <MoneyListRow key={person.id} number={offset + index + 1} title={person.name} detail={person.phone}
            href={moneyPersonHref(person.id, direction, overview)}>
            <TableCell className="text-right tabular-nums max-md:col-span-2 max-md:row-start-2 max-md:text-left">
              <span className="block text-xs text-muted-foreground md:hidden">{dictionary.openRecords}</span>
              {count.format(openRecords)}
            </TableCell>
            <TableCell className="px-4 text-right font-semibold tabular-nums max-md:col-start-3 max-md:row-start-2 max-md:px-2">
              <span className="block text-xs font-normal text-muted-foreground md:hidden">{dictionary.amountRemaining}</span>
              {money(remainingMinor)}
            </TableCell>
          </MoneyListRow>
        ))}
        {!balances.length && <TableEmpty colSpan={4}>{dictionary.noMoneyRecords}</TableEmpty>}
      </TableBody>
    </Table>
  )
}
