import { RotateCcw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Dictionary } from '@/lib/localization'
import { moneyKindLabel, moneyKinds } from '@/lib/money-accounts'
import type { MoneyDirection } from '@/lib/money-types'
import type { MoneyPerson } from '@/payload-types'

const all = 'all'

function FilterSelect({ label, value, options, onChange }: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  const selected = options.find((option) => option.value === value) ?? options[0]
  return (
    <Select value={selected.value} onValueChange={(next) => onChange(next === all ? '' : next ?? '')}>
      <SelectTrigger className="w-full" aria-label={label}>
        <SelectValue>{selected.label}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

export function MoneyFilters({ dictionary, direction, people, params, onChange, onReset }: {
  dictionary: Dictionary
  direction: MoneyDirection
  people?: MoneyPerson[]
  params: URLSearchParams
  onChange: (key: string, value: string) => void
  onReset: () => void
}) {
  const status = params.get('status') || all
  const statuses = [
    { value: all, label: dictionary.moneyLedger.allRecords },
    { value: 'outstanding', label: dictionary.moneyStatusOpen },
    { value: 'paid', label: dictionary.moneyStatusPaid },
    { value: 'voided', label: dictionary.voided },
  ]
  const openStatuses = [
    { value: 'outstanding', label: dictionary.openRecords },
    { value: 'open', label: dictionary.moneyStatusNotOverdue },
    { value: 'overdue', label: dictionary.moneyStatusOverdue },
  ]
  const open = openStatuses.some((option) => option.value === status)
  const kinds = moneyKinds[direction].map((value) => ({ value, label: moneyKindLabel(value, dictionary) }))
  return (
    <section aria-label={dictionary.moneyFilters} className="space-y-3">
      {!people && (
        <div className="flex flex-wrap items-center gap-3">
          <Tabs value={open ? 'outstanding' : status} onValueChange={(next) => onChange('status', next === all ? '' : String(next))}>
            <TabsList aria-label={dictionary.status}>
              {statuses.map(({ value, label }) => <TabsTrigger key={value} value={value}>{label}</TabsTrigger>)}
            </TabsList>
          </Tabs>
          {open && <div className="min-w-40">
            <FilterSelect label={dictionary.status} value={status} options={openStatuses} onChange={(value) => onChange('status', value)} />
          </div>}
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <Input type="search" className="sm:col-span-2" aria-label={dictionary.searchMoneyRecords}
          placeholder={dictionary.searchMoneyRecords} value={params.get('q') ?? ''} onChange={(event) => onChange('q', event.target.value)} />
        {people && <FilterSelect label={dictionary.person} value={params.get('person') ?? ''}
          options={[{ value: all, label: dictionary.allPeople }, ...people.map(({ name, id }) => ({ value: id, label: name }))]}
          onChange={(value) => onChange('person', value)} />}
        <FilterSelect label={dictionary.type} value={params.get('kind') ?? ''}
          options={[{ value: all, label: dictionary.allMoneyTypes }, ...kinds]}
          onChange={(value) => onChange('kind', value)} />
        {people && <FilterSelect label={dictionary.status} value={status}
          options={[...statuses, ...openStatuses.slice(1)]} onChange={(value) => onChange('status', value)} />}
        <Input type="date" aria-label={dictionary.fromDate} value={params.get('from') ?? ''} onChange={(event) => onChange('from', event.target.value)} />
        <Input type="date" aria-label={dictionary.toDate} value={params.get('to') ?? ''} onChange={(event) => onChange('to', event.target.value)} />
        <Button variant="outline" onClick={onReset}><RotateCcw aria-hidden="true" />{dictionary.resetFilters}</Button>
      </div>
    </section>
  )
}
