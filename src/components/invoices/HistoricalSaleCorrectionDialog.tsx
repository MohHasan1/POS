'use client'

import { Pencil } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode, type SubmitEvent } from 'react'

import type { ActionResult } from '@/actions/products'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { notifySuccess, type SuccessNotice } from '@/components/ui/sonner'
import type { Dictionary } from '@/lib/localization'

export function HistoricalSaleCorrectionDialog({
  title, description, dictionary, notice, canSave, onOpen, onSave, children,
}: {
  title: string
  description: string
  dictionary: Dictionary
  notice: SuccessNotice
  canSave: boolean
  onOpen: () => void
  onSave: () => Promise<ActionResult>
  children: ReactNode
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [saving, startTransition] = useTransition()

  function changeOpen(value: boolean) {
    if (saving) return
    if (value) onOpen()
    setError('')
    setOpen(value)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !canSave) return
    setError('')
    startTransition(async () => {
      const result = await onSave()
      if (!result.ok) {
        setError(result.error)
        return
      }
      setOpen(false)
      notifySuccess(dictionary, notice)
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <Pencil aria-hidden="true" /> {title}
      </DialogTrigger>
      <DialogContent showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} onChange={() => setError('')} className="space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">{children}</fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={saving} onClick={() => changeOpen(false)}>
              {dictionary.cancel}
            </Button>
            <Button type="submit" variant="success" disabled={saving || !canSave}>
              {saving ? dictionary.saving : dictionary.saveCorrection}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
