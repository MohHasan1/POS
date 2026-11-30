'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { adjustStockCountAction } from '@/actions/stock'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor } from '@/lib/money'
import type { Product } from '@/payload-types'

export function StockCountDialog({ dictionary, market, product }: {
  dictionary: Dictionary
  market: MarketProfile
  product: Pick<Product, 'id' | 'nameEnglish' | 'stockOnHand' | 'stockRevision'>
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const [open, setOpen] = useState(false)
  const [counted, setCounted] = useState('')
  const [requestId, setRequestId] = useState('')
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const initialCount = product.stockOnHand ?? 0

  function changeOpen(value: boolean) {
    if (pending) return
    if (value) {
      setCounted(String(Math.max(0, initialCount)))
      setRequestId(crypto.randomUUID())
      setRevision(product.stockRevision ?? 0)
      setError('')
    }
    setOpen(value)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const price = String(fields.get('cost') ?? '').trim()
    const unitCostMinor = price ? decimalToMinor(price, market) : undefined
    if (unitCostMinor === null) { setError(copy.invalidRows); return }
    setError('')
    startTransition(async () => {
      const result = await adjustStockCountAction({
        id: requestId, productId: product.id, countedPieces: Number(counted), expectedRevision: revision,
        unitCostMinor, note: String(fields.get('note') ?? ''),
      })
      if (!result.ok) { setError(result.error); router.refresh(); return }
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>{copy.adjust}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.adjust} · {product.nameEnglish}</DialogTitle>
          <DialogDescription>{copy.adjustHint} {copy.onHand} {initialCount}.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Label className="grid gap-1.5">{copy.counted}<Input type="number" min={0} step={1} required value={counted} onChange={(event) => setCounted(event.target.value)} /></Label>
          {Number(counted) > initialCount && <Label className="grid gap-1.5">{copy.openingCost}<Input name="cost" inputMode="decimal" /></Label>}
          <Label className="grid gap-1.5">{dictionary.reason}<Textarea name="note" required maxLength={500} /></Label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={() => changeOpen(false)}>{dictionary.cancel}</Button>
            <Button variant="success" type="submit" disabled={pending}>{pending ? dictionary.saving : dictionary.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
