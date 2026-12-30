'use client'

import { RotateCcw, Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useId, useState, type SubmitEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { invoiceHistoryHref, type InvoiceHistoryFilter } from '@/lib/invoice-history'
import type { Dictionary } from '@/lib/localization'

export function InvoiceHistoryFilters({ filter, dictionary, today }: {
  filter: InvoiceHistoryFilter
  dictionary: Dictionary
  today: string
}) {
  const router = useRouter()
  const id = useId()
  const [search, setSearch] = useState(filter.search)
  const [from, setFrom] = useState(filter.from ?? '')
  const [to, setTo] = useState(filter.to ?? '')

  function changeStart(date: string) {
    if (!date || !to || to === from || to < date) setTo(date)
    setFrom(date)
  }

  function apply(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    router.push(invoiceHistoryHref({ search: search.trim(), from, to, page: 1, sort: filter.sort }))
  }

  function reset() {
    setSearch('')
    setFrom('')
    setTo('')
    router.push('/invoices')
  }

  return (
    <form onSubmit={apply} role="search" className="flex flex-wrap items-end gap-3 border-b p-3">
      <div className="w-full space-y-1.5 sm:max-w-xs">
        <Label htmlFor={id + '-search'}>{dictionary.search}</Label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground" aria-hidden="true" />
          <Input id={id + '-search'} className="pl-8" name="q" value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`${dictionary.invoiceNumber} / ${dictionary.paperReference}`} />
        </div>
      </div>
      <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:w-auto">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={id + '-from'}>{dictionary.fromDate}</Label>
          <Input id={id + '-from'} className="min-w-0" name="from" type="date" value={from} max={today}
            onChange={(event) => changeStart(event.target.value)} />
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={id + '-to'}>{dictionary.toDate}</Label>
          <Input id={id + '-to'} className="min-w-0" name="to" type="date" value={to} min={from || undefined} max={today}
            onChange={(event) => setTo(event.target.value)} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit">{dictionary.applyFilter}</Button>
        <Button type="button" variant="outline" onClick={reset}>
          <RotateCcw aria-hidden="true" /> {dictionary.resetFilters}
        </Button>
      </div>
    </form>
  )
}
