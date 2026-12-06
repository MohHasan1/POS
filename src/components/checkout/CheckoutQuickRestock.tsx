'use client'

import { useEffect, useState } from 'react'

import { getQuickRestockDetailsAction } from '@/actions/stock'
import { StockPurchaseForm } from '@/components/stock/StockPurchaseForm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import type { MoneyPerson } from '@/payload-types'

type QuickRestockDetails = {
  dictionary: Dictionary
  market: MarketProfile
  people: MoneyPerson[]
  preferredUnitKey?: string
  productId: string
  requestedPieces: number
  returnPath: '/checkout' | '/historical-sales'
  today: string
}

function QuickRestockForm({
  dictionary, market, people, preferredUnitKey, productId, requestedPieces, returnPath, today, onCancel, onSaved, onSavingChange,
}: QuickRestockDetails & { onCancel: () => void; onSaved: () => void; onSavingChange: (saving: boolean) => void }) {
  const [details, setDetails] = useState<Awaited<ReturnType<typeof getQuickRestockDetailsAction>> | 'failed' | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)

  useEffect(() => {
    let active = true
    void getQuickRestockDetailsAction(productId, returnPath).then(
      (result) => { if (active) setDetails(result) },
      () => { if (active) setDetails('failed') },
    )
    return () => { active = false }
  }, [productId, returnPath, loadAttempt])

  if (details === null) return <p role="status" className="text-muted-foreground">{dictionary.loading}</p>
  if (details === 'failed') {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-destructive">{dictionary.genericError}</p>
        <Button type="button" variant="outline" onClick={() => { setDetails(null); setLoadAttempt((attempt) => attempt + 1) }}>
          {dictionary.stock.retryRestock}
        </Button>
      </div>
    )
  }
  if (!details.ok) return <p role="alert" className="text-destructive">{dictionary.stock.quickRestockUnavailable}</p>

  return <StockPurchaseForm dictionary={dictionary} market={market} people={people} prices={details.prices}
    products={[details.product]} initialProductId={productId} today={today}
    quickRestock={{ preferredUnitKey, requestedPieces, onCancel, onSaved, onSavingChange }} />
}

export function CheckoutQuickRestock({ disabled, ...details }: QuickRestockDetails & { disabled: boolean }) {
  const { dictionary } = details
  const copy = dictionary.stock
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (saving) return
      if (next) setSaved(false)
      setOpen(next)
    }}>
      {saved && <span role="status" className="text-xs text-muted-foreground">{copy.quickRestockSaved}</span>}
      <DialogTrigger disabled={disabled} render={<Button type="button" size="sm" variant="outline" />}>
        {copy.quickRestock}
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>{copy.quickRestock}</DialogTitle>
          <DialogDescription>{copy.quickRestockDescription}</DialogDescription>
        </DialogHeader>
        {open && <QuickRestockForm {...details} onCancel={() => setOpen(false)} onSavingChange={setSaving}
          onSaved={() => { setOpen(false); setSaved(true) }} />}
      </DialogContent>
    </Dialog>
  )
}
