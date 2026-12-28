'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { Trash2, RotateCcw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { changeCountHistoryAction, purgeCountHistoryAction } from '@/actions/stock'
import { Button } from '@/components/ui/button'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { Dialog, DialogTrigger } from '@/components/ui/dialog'
import type { Dictionary } from '@/lib/localization'
import { stockHref } from '@/lib/stock-query'

export function StockCountHistoryAction({ productId, movementId, restore = false, purge = false, dictionary }: {
  productId: string
  movementId?: string
  restore?: boolean
  purge?: boolean
  dictionary: Dictionary
}) {
  const router = useRouter()
  const copy = dictionary.stock.countHistory
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const bulk = movementId === undefined
  const label = purge ? (bulk ? dictionary.stock.purgeEligible : dictionary.stock.purge) : bulk ? copy.clear : copy.delete

  function submit() {
    setError('')
    startTransition(async () => {
      const result = purge ? await purgeCountHistoryAction({ productId, movementId }) :
        await changeCountHistoryAction({ productId, movementId, deleted: !restore })
      if (!result.ok) {
        setError(result.error)
        return
      }
      notifySuccess(dictionary, restore ? 'countRestored' : purge ? 'countDeleted' : 'countHidden')
      setOpen(false)
      router.replace(stockHref(`/stock/products/${encodeURIComponent(productId)}`, { history: restore || purge ? 'deleted' : undefined }), { scroll: false })
      router.refresh()
    })
  }

  if (restore) {
    return (
      <div className="space-y-1">
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={submit}>
          <RotateCcw aria-hidden="true" />{pending ? dictionary.saving : copy.restore}
        </Button>
        {error && <p role="alert" className="max-w-48 whitespace-normal text-sm text-destructive">{error}</p>}
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (!pending) {
        setOpen(next)
        setError('')
      }
    }}>
      <DialogTrigger render={<Button type="button" variant={bulk ? 'destructive' : 'destructive-subtle'}
        size={bulk ? 'sm' : 'icon-sm'} aria-label={label} title={label} />}>
        <Trash2 aria-hidden="true" />{bulk && label}
      </DialogTrigger>
      <ConfirmationDialog
        title={label}
        description={purge ? dictionary.stock.purgeWarning : bulk ? copy.clearWarning : copy.deleteWarning}
        cancelLabel={dictionary.cancel}
        confirmLabel={pending ? dictionary.saving : label}
        destructive
        confirmDisabled={pending}
        onConfirm={submit}
      >
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </ConfirmationDialog>
    </Dialog>
  )
}
