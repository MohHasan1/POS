'use client'

import { useState, useTransition } from 'react'

import { getQuickExpenseOptionsAction } from '@/actions/expenses'
import { ExpenseRecordDialog } from '@/components/expenses/ExpenseRecordDialog'
import { Button } from '@/components/ui/button'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'

type ExpenseOptions = Extract<Awaited<ReturnType<typeof getQuickExpenseOptionsAction>>, { ok: true }>['data']

export function QuickExpenseButton({ dictionary, market, disabled }: {
  dictionary: Dictionary
  market: MarketProfile
  disabled: boolean
}) {
  const [options, setOptions] = useState<ExpenseOptions>()
  const [error, setError] = useState('')
  const [loading, startTransition] = useTransition()

  function open() {
    setError('')
    startTransition(async () => {
      try {
        const result = await getQuickExpenseOptionsAction()
        if (result.ok && result.data) setOptions(result.data)
        else setError(result.ok ? dictionary.genericError : result.error)
      } catch {
        setError(dictionary.genericError)
      }
    })
  }

  return (
    <>
      <Button type="button" variant="add" size="lg" onClick={open} disabled={disabled || loading} aria-busy={loading}>
        {loading ? dictionary.loading : dictionary.addExpense}
      </Button>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {options && (
        <ExpenseRecordDialog mode={{ kind: 'quick' }} categories={options.categories} today={options.today}
          dictionary={dictionary} market={market} onClose={() => setOptions(undefined)} />
      )}
    </>
  )
}
