'use client'

import { Pencil } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { updateMoneyRecordDetailsAction } from '@/actions/money'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { notifySuccess } from '@/components/ui/sonner'
import type { Dictionary } from '@/lib/localization'
import type { MoneyAccount } from '@/payload-types'
import { MoneyRecordDetailsFields, readRecordDetails } from './MoneyRecordDetailsFields'

export function MoneyRecordDetailsDialog({ account, dictionary }: {
  account: MoneyAccount
  dictionary: Dictionary
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const copy = dictionary.moneyLedger

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const details = readRecordDetails(event.currentTarget)
    setError('')
    startTransition(async () => {
      const result = await updateMoneyRecordDetailsAction(account.id, details)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setOpen(false)
      notifySuccess(dictionary, 'moneyRecordUpdated')
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (pending) return
      setError('')
      setOpen(next)
    }}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <Pencil aria-hidden="true" />{copy.editDetails}
      </DialogTrigger>
      <DialogContent size="lg" showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>{copy.editDetails}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{account.personSnapshot.name} · {account.recordNumber}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <MoneyRecordDetailsFields account={account} dictionary={dictionary} supplierReference={account.kind === 'pastTransaction'} />
          {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="cancel" disabled={pending} onClick={() => setOpen(false)}>{dictionary.cancel}</Button>
            <Button type="submit" variant="success" disabled={pending}>{pending ? dictionary.saving : dictionary.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
