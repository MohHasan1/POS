'use client'

import { useId, useState } from 'react'

import { correctHistoricalSaleDateAction } from '@/actions/historical-sales'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'

import { HistoricalSaleCorrectionDialog } from './HistoricalSaleCorrectionDialog'

type HistoricalSaleDateDialogProps = {
  invoiceId: string
  originalDate: string
  today: string
  payments: { id: string; label: string }[]
  dictionary: Dictionary
}

export function HistoricalSaleDateDialog({
  invoiceId, originalDate, today, payments, dictionary,
}: HistoricalSaleDateDialogProps) {
  const dateId = useId()
  const [saleDate, setSaleDate] = useState(originalDate)
  const [paymentIds, setPaymentIds] = useState<string[]>([])
  const copy = dictionary.saleDateCorrection

  function reset() {
    setSaleDate(originalDate)
    setPaymentIds(payments.length === 1 ? [payments[0].id] : [])
  }

  return (
    <HistoricalSaleCorrectionDialog
      title={copy.title} description={copy.description} dictionary={dictionary} notice="saleDateUpdated"
      canSave={!!saleDate && saleDate !== originalDate}
      onOpen={reset}
      onSave={() => correctHistoricalSaleDateAction({ invoiceId, originalDate, saleDate, paymentIds })}
    >
      <div className="grid gap-2">
        <Label htmlFor={dateId}>{copy.newDate}</Label>
        <Input id={dateId} type="date" required max={today} value={saleDate}
          onChange={(event) => setSaleDate(event.target.value)} />
      </div>
      {payments.length > 0 && (
        <div className="space-y-3">
          {payments.map(({ id, label }) => (
            <Label key={id} className="items-start gap-3">
              <Checkbox checked={paymentIds.includes(id)}
                onCheckedChange={(checked) => setPaymentIds(checked ? [...paymentIds, id] : paymentIds.filter((value) => value !== id))} />
              <span className="grid gap-1">
                {copy.movePayment}
                <span className="font-normal text-muted-foreground">{label}</span>
              </span>
            </Label>
          ))}
          <p className="text-sm text-muted-foreground">{copy.laterPayments}</p>
        </div>
      )}
    </HistoricalSaleCorrectionDialog>
  )
}
