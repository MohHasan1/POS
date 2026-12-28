'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { useState, useTransition } from 'react'

import { changeCashMovementShiftAction } from '@/actions/cash'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { CashWorkShift } from '@/lib/cash-shifts'
import type { Dictionary } from '@/lib/localization'

export function CashMovementShiftDialog({ movementId, shift, note, dictionary, onClose, onSaved }: {
  movementId: string
  shift: CashWorkShift
  note?: string | null
  dictionary: Dictionary
  onClose: () => void
  onSaved: () => void
}) {
  const copy = dictionary.cashSummary
  const target = shift === 'morning' ? 'evening' : 'morning'
  const from = shift === 'morning' ? copy.shiftMorning : copy.shiftEvening
  const to = target === 'morning' ? copy.shiftMorning : copy.shiftEvening
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  function changeShift() {
    setError('')
    startTransition(async () => {
      const result = await changeCashMovementShiftAction({ movementId, shift: target })
      if (result.status === 'saved') {
        notifySuccess(dictionary, 'movementMoved')
        onSaved()
      } else setError(copy.changeShiftErrors[result.status])
    })
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{copy.changeShift}</DialogTitle>
          <DialogDescription>{copy.changeShiftHelp.replace('{from}', from).replace('{to}', to)}</DialogDescription>
        </DialogHeader>
        {note && <p className="text-sm wrap-anywhere">{note}</p>}
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="cancel" disabled={pending} onClick={onClose}>{dictionary.cancel}</Button>
          <Button type="button" variant="success" disabled={pending} onClick={changeShift}>
            {pending ? dictionary.saving : copy.moveToShift.replace('{shift}', to)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
