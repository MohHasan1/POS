import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { CountPrice } from '@/lib/stock-count-cost'
import type { Product } from '@/payload-types'
import { CountCostFields } from './CountCostFields'

export function StockCountCost({ product, dictionary, market, numberLocale, unitKey, manual,
  suggested, total, invalid, onUnitChange, onManualChange }: {
  product: Product
  dictionary: Dictionary
  market: MarketProfile
  numberLocale: string
  unitKey: string
  manual: string
  suggested?: CountPrice
  total?: number
  invalid: boolean
  onUnitChange: (key: string) => void
  onManualChange: (value: string) => void
}) {
  const copy = dictionary.stock
  return (
    <Accordion defaultValue={!suggested || invalid ? ['cost'] : []} className="rounded-lg border">
      <AccordionItem value="cost">
        <AccordionTrigger className="px-3 py-2.5 sm:px-3">
          <span className="flex flex-1 flex-wrap items-center justify-between gap-2">
            {copy.initialCost}
            <strong className="tabular-nums">
              {total === undefined ? copy.costNotSet : formatMoney(total, market, numberLocale)}
            </strong>
          </span>
        </AccordionTrigger>
        <AccordionContent className="px-3 pt-1 pb-3">
          <CountCostFields dictionary={dictionary} market={market} product={product} unitKey={unitKey}
            onUnitChange={onUnitChange} manual={manual} onManualChange={onManualChange} suggested={suggested} />
        </AccordionContent>
      </AccordionItem>
      {invalid && <p className="px-3 pb-2 text-sm text-destructive" role="alert">{copy.invalidCountCost}</p>}
    </Accordion>
  )
}
