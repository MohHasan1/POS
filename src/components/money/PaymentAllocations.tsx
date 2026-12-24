import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney, minorToDecimal } from '@/lib/money'
import { moneyRecordName } from '@/lib/money-accounts'
import type { MoneyRecordSummary } from '@/lib/money-types'

export type AllocationDraft = Record<string, string | null | undefined>

export function PaymentAllocations({ dictionary, market, records, allocations, draft, onChange, total }: {
  dictionary: Dictionary
  market: MarketProfile
  records: MoneyRecordSummary[]
  allocations: { accountId: string; amountMinor: number; valid: boolean }[]
  draft: AllocationDraft
  onChange: (draft: AllocationDraft) => void
  total: number
}) {
  const copy = dictionary.moneyLedger
  const money = (value: number) => formatMoney(value, market)
  const allocated = allocations.reduce((sum, row) => sum + row.amountMinor, 0)
  return (
    <div className="space-y-3 sm:col-span-2">
      <div className="max-h-64 divide-y overflow-y-auto rounded-lg bg-muted/40 px-3">
        {records.map(({ account, remainingMinor }, index) => {
          const { amountMinor, valid } = allocations[index]
          const id = account.id
          const selected = draft[id] !== null
          const title = moneyRecordName(account, dictionary)
          return (
            <div key={id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-3 sm:grid-cols-[auto_minmax(0,1fr)_8rem_8rem]">
              <Checkbox id={id} checked={selected} onCheckedChange={(checked) =>
                onChange({ ...draft, [id]: checked ? undefined : null })} />
              <Label htmlFor={id} className="block min-w-0">
                <span className="block truncate">{title}</span>
                <span className="block text-xs font-normal text-muted-foreground">{account.recordNumber} · {money(remainingMinor)}</span>
              </Label>
              <Input className="col-start-2 tabular-nums sm:col-start-auto" inputMode="decimal"
                aria-label={`${copy.allocate} ${account.recordNumber}`} disabled={!selected} aria-invalid={!valid}
                value={draft[id] ?? minorToDecimal(amountMinor, market)}
                onChange={(event) => onChange({ ...draft, [id]: event.target.value })} />
              <div className="col-start-2 text-sm sm:col-start-auto sm:text-right">
                <span className="text-xs text-muted-foreground">{copy.newBalance}</span>
                <p className="font-medium tabular-nums">{valid ? money(remainingMinor - amountMinor) : '—'}</p>
              </div>
            </div>
          )
        })}
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-sm tabular-nums" aria-live="polite">
        <span>{copy.allocated} <strong>{money(allocated)}</strong></span>
        <span>{copy.unallocated} <strong>{money(total - allocated)}</strong></span>
      </div>
    </div>
  )
}
