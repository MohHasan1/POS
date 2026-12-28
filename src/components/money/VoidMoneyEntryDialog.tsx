import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { voidMoneyAccountAction, voidMoneyAdditionAction, voidMoneyPaymentAction } from '@/actions/money'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { Dialog } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { notifySuccess } from '@/components/ui/sonner'
import { Textarea } from '@/components/ui/textarea'
import type { Dictionary } from '@/lib/localization'
import type { MoneyLedgerRow } from '@/lib/money-types'

export function VoidMoneyEntryDialog({ row, dictionary, onClose }: {
  row: MoneyLedgerRow
  dictionary: Dictionary
  onClose: () => void
}) {
  const router = useRouter()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const copy = dictionary.moneyLedger
  const split = row.kind === 'payment' && Boolean(row.payment.paymentGroupId)
  const message = {
    opening: [dictionary.voidMoneyRecord, copy.voidRecordHelp],
    addition: [copy.voidAddition, copy.voidAdditionHelp],
    payment: split ? [copy.voidSplit, copy.voidSplitHelp] : [dictionary.voidPayment, dictionary.voidPaymentWarning],
  }
  if (row.kind === 'credit') return null
  const [title, description] = message[row.kind]
  const submit = {
    opening: voidMoneyAccountAction,
    addition: voidMoneyAdditionAction,
    payment: voidMoneyPaymentAction,
  }[row.kind]

  function confirm() {
    setError('')
    startTransition(async () => {
      const result = await submit(row.id, reason)
      if (!result.ok) return setError(result.error)
      notifySuccess(dictionary, row.kind === 'payment' ? 'paymentVoided' : row.kind === 'addition' ? 'additionVoided' : 'moneyRecordVoided')
      onClose()
      router.refresh()
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <ConfirmationDialog title={title} description={description} cancelLabel={dictionary.cancel}
        confirmLabel={dictionary.void} confirmDisabled={pending || !reason.trim()} destructive onConfirm={confirm}>
        <div className="space-y-1.5">
          <Label htmlFor="void-money-reason">{dictionary.reason} *</Label>
          <Textarea id="void-money-reason" required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
        </div>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      </ConfirmationDialog>
    </Dialog>
  )
}
