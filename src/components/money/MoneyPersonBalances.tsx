import { ArrowRight } from 'lucide-react'

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { NavigationButtonLink } from '@/components/ui/button'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { moneyPersonHref } from '@/lib/money-accounts'
import type { MoneyDirection, MoneyPersonPreview } from '@/lib/money-types'
import { MoneyRecordsTable } from './MoneyRecordsTable'

export function MoneyPersonBalances({ balances, dictionary, locale, money, direction, market, expanded, onExpand, overview }: {
  balances: MoneyPersonPreview[]
  dictionary: Dictionary
  locale: string
  money: (value: number) => string
  direction: MoneyDirection
  market: MarketProfile
  expanded: string
  onExpand: (id: string) => void
  overview: string
}) {
  const count = new Intl.NumberFormat(locale)
  if (!balances.length) return <p className="p-6 text-center text-sm text-muted-foreground">{dictionary.noMoneyRecords}</p>
  return (
    <Accordion value={expanded ? [expanded] : []} onValueChange={(ids: string[]) => onExpand(ids[0] ?? '')}
      className="divide-y divide-border/80">
      {balances.map(({ person, openRecords, remainingMinor, records }) => (
        <AccordionItem key={person.id} value={person.id}>
          <AccordionTrigger className="min-h-16">
            <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(9rem,auto)]">
              <span className="min-w-0">
                <span className="block text-base font-semibold wrap-anywhere">{person.name}</span>
                {person.phone && <span className="block text-xs font-normal text-muted-foreground">{person.phone}</span>}
              </span>
              <span className="col-start-1 row-start-2 text-xs font-normal text-muted-foreground sm:col-start-auto sm:row-start-auto sm:text-sm">
                {count.format(openRecords)} {dictionary.openRecords.toLocaleLowerCase()}
              </span>
              <span className="col-start-2 row-span-2 row-start-1 text-right sm:col-start-auto sm:row-span-1 sm:row-start-auto">
                <span className="block text-xs font-normal text-muted-foreground">{dictionary.amountRemaining}</span>
                <strong className="block text-base font-semibold tabular-nums">{money(remainingMinor)}</strong>
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent className="space-y-3 px-4 pt-1 pb-4 sm:px-5">
            <div className="overflow-hidden rounded-md border">
              <MoneyRecordsTable preview records={records} dictionary={dictionary} direction={direction}
                market={market} locale={locale} money={money} />
            </div>
            <div className="flex justify-end">
              <NavigationButtonLink size="lg" href={moneyPersonHref(person.id, direction, overview)}>
                {dictionary.moneyLedger.viewAll}<ArrowRight aria-hidden="true" />
              </NavigationButtonLink>
            </div>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
