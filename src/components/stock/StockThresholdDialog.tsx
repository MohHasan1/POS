'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { updateStockThresholdAction } from '@/actions/stock'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { notifySuccess } from '@/components/ui/sonner'
import type { Dictionary } from '@/lib/localization'
import { StockThresholdField } from './StockThresholdField'

export function StockThresholdDialog({ dictionary, productId, productName, minimum }: {
  dictionary: Dictionary
  productId: string
  productName: string
  minimum?: number | null
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const threshold = value === '' ? null : Number(value)

  function changeOpen(next: boolean) {
    if (pending) return
    if (next) {
      setValue(minimum?.toString() ?? '')
      setError('')
    }
    setOpen(next)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || threshold === (minimum ?? null)) return
    setError('')
    startTransition(async () => {
      const result = await updateStockThresholdAction({ productId, lowStockThreshold: threshold })
      if (!result.ok) {
        setError(result.error)
        return
      }
      notifySuccess(dictionary, 'stockLimitUpdated')
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}
        aria-label={copy.adjustMinimum + ' · ' + productName}>
        {copy.adjustMinimum}
      </DialogTrigger>
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>{copy.adjustMinimum} · {productName}</DialogTitle>
          <DialogDescription>{copy.minimumHint}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <StockThresholdField label={copy.lowThreshold} value={value} onChange={setValue} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={() => changeOpen(false)}>{dictionary.cancel}</Button>
            <Button type="submit" variant="success" disabled={pending || threshold === (minimum ?? null)}>
              {pending ? dictionary.saving : dictionary.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
