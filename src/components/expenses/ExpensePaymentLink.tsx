'use client'

import { useEffect, useState } from 'react'

import { getQuickExpensePaymentsAction } from '@/actions/expenses'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { ExpensePaymentMethod } from '@/lib/expense-types'
import type { Dictionary } from '@/lib/localization'
import type { ExpenseCashLink } from '@/services/cash-report'

type PaymentLookup = { key: string; links: ExpenseCashLink[]; error?: string }

export function useQuickExpensePayments(enabled: boolean, date: string, method: ExpensePaymentMethod, amountMinor: number | null, genericError: string) {
  const [lookup, setLookup] = useState<PaymentLookup>()
  const key = enabled && date && amountMinor && amountMinor > 0 && (method === 'cash' || method === 'bank')
    ? [date, method, amountMinor].join('/') : ''

  useEffect(() => {
    if (!key || !amountMinor || method === 'other' || lookup?.key === key) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const result = await getQuickExpensePaymentsAction({ date, method, amountMinor })
        if (active) setLookup(result.ok ? { key, links: result.data ?? [] } : { key, links: [], error: result.error })
      } catch {
        if (active) setLookup({ key, links: [], error: genericError })
      }
    }, 200)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [date, method, amountMinor, key, lookup?.key, genericError])

  const current = lookup?.key === key ? lookup : undefined
  return {
    links: current?.links ?? [],
    error: current?.error,
    pending: Boolean(key && !current),
    retry: () => setLookup(undefined),
  }
}

export function ExpensePaymentLink({ dictionary, payments, value, onChange, required }: {
  dictionary: Dictionary
  payments: ExpenseCashLink[]
  value: string
  onChange: (id: string) => void
  required: boolean
}) {
  const items = [
    { value: 'separate', label: dictionary.cashSummary.newExpensePayment },
    ...payments.map(({ id, label, date }) => ({ value: id, label: `${label} · ${date}` })),
  ]
  return (
    <div className="space-y-1.5 sm:col-span-2">
      <Label htmlFor="expense-money-link">{dictionary.cashSummary.expenseLink}</Label>
      <Select value={value || (required ? null : 'separate')} onValueChange={(id) => onChange(id || '')} items={items}>
        <SelectTrigger id="expense-money-link" className="w-full">
          <SelectValue placeholder={dictionary.chooseExpensePayment} />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}
