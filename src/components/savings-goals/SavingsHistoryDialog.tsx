'use client'

import { useCallback, useEffect, useState } from 'react'

import { getSavingsHistoryAction } from '@/actions/savings-goals'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatMarketDate, dateInputToISOString } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { GoalView } from '@/lib/savings-goals'
import type { SavingsEntry } from '@/payload-types'

export function SavingsHistoryDialog({ view, dictionary, market, locale, onClose }: {
  view: GoalView
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  onClose: () => void
}) {
  const copy = dictionary.savingsGoals
  const [entries, setEntries] = useState<SavingsEntry[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const id = view.goal.id
  const format = (amount: number) => formatMoney(amount, market, locale)
  const load = useCallback((nextPage: number) => getSavingsHistoryAction(id, nextPage).then((result) => {
      if (!result.ok) {
        setError(copy.errors[result.error])
        setBusy(false)
        return
      }
      setError('')
      setEntries((current) => nextPage === 1 ? result.data.entries : [...current, ...result.data.entries])
      setHasMore(result.data.hasNextPage)
      setPage(nextPage)
      setBusy(false)
    }, () => {
      setError(copy.errors.unavailable)
      setBusy(false)
    }), [copy.errors, id])
  useEffect(() => { void Promise.resolve().then(() => load(1)) }, [load])

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.history}</DialogTitle>
          <DialogDescription>{view.goal.name}</DialogDescription>
        </DialogHeader>
        {view.usedForPaymentsMinor > 0 && <p className="rounded-lg bg-muted p-2 text-sm">
          {copy.usedForPayments} <strong>{format(view.usedForPaymentsMinor)}</strong>
        </p>}
        {entries.length > 0 && <ul className="divide-y">
          {entries.map((entry) => <li key={entry.id} className="flex justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="font-medium">{entry.priorSavings ? copy.alreadySaved : entry.deltaMinor > 0 ? copy.savedEntry : copy.releasedEntry}</p>
              <p className="text-xs text-muted-foreground">{formatMarketDate(dateInputToISOString(entry.businessDate, market), market, locale)}</p>
              {entry.note && <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">{entry.note}</p>}
            </div>
            <div className="shrink-0 tabular-nums">{entry.deltaMinor > 0 ? '+' : '−'}{format(Math.abs(entry.deltaMinor))}</div>
          </li>)}
        </ul>}
        {busy && <p role="status" className="text-sm text-muted-foreground">{dictionary.loading}</p>}
        {!busy && !error && !entries.length && <p className="text-sm text-muted-foreground">{copy.noHistory}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          {(hasMore || error) && <Button type="button" variant="outline" disabled={busy} onClick={() => {
            setBusy(true)
            void load(entries.length ? page + 1 : 1)
          }}>{copy.loadMore}</Button>}
          <Button type="button" variant="cancel" onClick={onClose}>{dictionary.close}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
