'use client'

import { useState } from 'react'

import { MoneyPagination } from '@/components/money/MoneyPagination'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { Dictionary } from '@/lib/localization'
import type { MoneyPersonBalance } from '@/lib/money-types'

const PAGE_SIZE = 9

export function MoneyPersonBalances({ balances, dictionary, displayLocale, money, selectedId, onSelect }: {
  balances: MoneyPersonBalance[]
  dictionary: Dictionary
  displayLocale: string
  money: (value: number) => string
  selectedId: string
  onSelect: (personId: string) => void
}) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const query = search.trim().toLocaleLowerCase(displayLocale)
  const byName = new Intl.Collator(displayLocale, { sensitivity: 'base' })
  const matching = balances
    .filter(({ person }) => !query ||
      person.name.toLocaleLowerCase(displayLocale).includes(query) || person.phone?.includes(query))
    .sort((a, b) => byName.compare(a.person.name, b.person.name) || a.person.id.localeCompare(b.person.id))
  const totalPages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const visible = matching.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const count = new Intl.NumberFormat(displayLocale)

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-3 sm:flex-row sm:items-center">
        <CardTitle>{dictionary.balancesByPerson}</CardTitle>
        <Input
          aria-label={dictionary.searchPersonBalances}
          className="w-full sm:w-60"
          placeholder={dictionary.searchPersonBalances}
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setPage(1)
          }}
        />
      </CardHeader>
      <CardContent className="space-y-3">
        {visible.length > 0 ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map(({ openRecords, person, remainingMinor }) => (
              <Button
                key={person.id}
                type="button"
                variant={selectedId === person.id ? 'secondary' : 'ghost'}
                aria-pressed={selectedId === person.id}
                className="h-auto min-w-0 justify-start rounded-lg bg-muted/50 p-3 text-left aria-pressed:bg-primary/15 aria-pressed:text-primary"
                onClick={() => onSelect(person.id)}
              >
                <span className="block w-full min-w-0">
                  <span className="block truncate font-medium">{person.name}</span>
                  {person.phone && <span className="block text-xs text-muted-foreground">{person.phone}</span>}
                  <span className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
                    <span>{count.format(openRecords)} {dictionary.openRecords.toLocaleLowerCase()}</span>
                    <strong className="tabular-nums">{money(remainingMinor)}</strong>
                  </span>
                </span>
              </Button>
            ))}
          </div>
        ) : (
          <p className="py-4 text-center text-sm text-muted-foreground">
            {query && balances.length ? dictionary.noPeople : dictionary.noPeopleBalances}
          </p>
        )}
        <MoneyPagination dictionary={dictionary} page={currentPage} totalPages={totalPages} onPageChange={setPage} />
      </CardContent>
    </Card>
  )
}
