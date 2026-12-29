'use client'

import { useId, useState } from 'react'

import { correctHistoricalSaleNumberAction } from '@/actions/historical-sales'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { maxInvoiceNumberLength } from '@/lib/invoice-number'
import type { Dictionary } from '@/lib/localization'

import { HistoricalSaleCorrectionDialog } from './HistoricalSaleCorrectionDialog'

export function HistoricalSaleNumberDialog({ invoiceId, originalNumber, dictionary }: {
  invoiceId: string
  originalNumber: string
  dictionary: Dictionary
}) {
  const id = useId()
  const [invoiceNumber, setInvoiceNumber] = useState(originalNumber)
  const copy = dictionary.saleNumberCorrection
  const number = invoiceNumber.trim()

  return (
    <HistoricalSaleCorrectionDialog
      title={copy.title} description={copy.description} dictionary={dictionary} notice="saleNumberUpdated"
      canSave={!!number && number !== originalNumber}
      onOpen={() => setInvoiceNumber(originalNumber)}
      onSave={() => correctHistoricalSaleNumberAction({ invoiceId, originalNumber, invoiceNumber: number })}
    >
      <p className="text-sm text-muted-foreground">
        {dictionary.invoiceNumber} <span className="break-all font-medium text-foreground" dir="auto">{originalNumber}</span>
      </p>
      <div className="grid gap-2">
        <Label htmlFor={id}>{copy.newNumber}</Label>
        <Input id={id} required maxLength={maxInvoiceNumberLength} autoComplete="off" dir="auto"
          value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} />
      </div>
    </HistoricalSaleCorrectionDialog>
  )
}
