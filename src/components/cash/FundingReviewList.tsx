import { useState, useTransition } from 'react'

import { confirmFundingAction } from '@/actions/cash'
import { Button } from '@/components/ui/button'
import { SettingsSection } from '@/components/ui/settings-section'
import { notifySuccess } from '@/components/ui/sonner'
import type { Dictionary } from '@/lib/localization'
import type { FundingReview } from '@/services/funding-review'

export function FundingReviewList({ entries, dictionary, money, date, onSaved }: {
  entries: FundingReview
  dictionary: Dictionary
  money: (amount: number) => string
  date: (value: string) => string
  onSaved: () => void
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState('')
  const copy = dictionary.funding
  if (!entries.length) return null

  function confirm(entry: FundingReview[number]) {
    setError('')
    startTransition(async () => {
      const result = await confirmFundingAction({ id: entry.id, kind: entry.kind, updatedAt: entry.updatedAt })
      if (!result.ok) return setError(result.error)
      notifySuccess(dictionary, 'paymentSourceSaved')
      onSaved()
    })
  }

  return (
    <SettingsSection title={copy.pending + ' (' + entries.length + ')'}>
      <p className="text-sm text-muted-foreground">{copy.pendingHint}</p>
      <ul className="divide-y">
        {entries.map((entry) => (
          <li className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm" key={entry.kind + entry.id}>
            <div>
              <p className="font-medium">{entry.name} · {money(entry.amount)}</p>
              <p className="text-muted-foreground">{date(entry.date)}</p>
            </div>
            <Button variant="outline" disabled={pending} onClick={() => confirm(entry)}>
              {entry.bank ? copy.confirmBank : copy.confirmOutside}
            </Button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </SettingsSection>
  )
}
