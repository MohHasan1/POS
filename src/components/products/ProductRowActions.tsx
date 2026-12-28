'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { ChartNoAxesCombined, Ellipsis, PackagePlus, Pencil, Power, Tag } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type RefObject, useRef, useState, useTransition } from 'react'

import { setProductActiveAction } from '@/actions/products'
import { ActionGroups } from '@/components/ui/action-groups'
import { Button, buttonVariants } from '@/components/ui/button'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { Dialog } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip } from '@/components/ui/tooltip'
import type { Dictionary } from '@/lib/localization'
import type { ProductSummary } from '@/lib/pos-types'
import { stockProductHref, stockRestockHref } from '@/lib/stock'

export function ProductRowActions({ product, dictionary, onEdit }: {
  product: ProductSummary
  dictionary: Dictionary
  onEdit: (product: ProductSummary, focus: RefObject<HTMLButtonElement | null>) => void
}) {
  const router = useRouter()
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const toggleLabel = product.active ? dictionary.deactivate : dictionary.activate
  const actionsLabel = dictionary.productOverview.actionsFor.replace('{product}', () => product.nameEnglish)

  function confirmActivation() {
    setError('')
    setConfirmOpen(true)
  }

  function toggleActive() {
    setError('')
    startTransition(async () => {
      const result = await setProductActiveAction(product.id, !product.active)
      if (!result.ok) {
        setError(result.error)
        return
      }
      notifySuccess(dictionary, product.active ? 'productDeactivated' : 'productActivated')
      setConfirmOpen(false)
      router.refresh()
    })
  }

  return (
    <ActionGroups compact className="justify-end" navigation={<>
      <Tooltip label={dictionary.productDetails.stats} trigger={
        <Link href={`/products/${encodeURIComponent(product.id)}`} prefetch={false}
          className={buttonVariants({ size: 'icon', variant: 'outline' })} aria-label={dictionary.productDetails.stats}>
          <ChartNoAxesCombined aria-hidden="true" />
        </Link>
      } />
      {product.active && product.trackStock && (
        <Tooltip label={dictionary.stock.restock} trigger={
          <Link href={stockRestockHref(product.id)} prefetch={false}
            className={buttonVariants({ size: 'icon', variant: 'outline' })} aria-label={dictionary.stock.restock}>
            <PackagePlus aria-hidden="true" />
          </Link>
        } />
      )}
      <Tooltip label={dictionary.stock.settings} trigger={
        <Link href={stockProductHref(product.id)} prefetch={false}
          className={buttonVariants({ size: 'icon', variant: 'outline' })} aria-label={dictionary.stock.settings}>
          <Tag aria-hidden="true" />
        </Link>
      } />
    </>} actions={<>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button ref={menuTrigger} type="button" variant="ghost" size="icon" aria-label={actionsLabel} title={dictionary.actions} />}>
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={() => onEdit(product, menuTrigger)}>
            <Pencil aria-hidden="true" />{dictionary.edit}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={confirmActivation} disabled={pending} className={product.active ? 'text-destructive' : 'text-success'}>
            <Power aria-hidden="true" />{toggleLabel}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={confirmOpen} onOpenChange={(open) => { if (!pending) setConfirmOpen(open) }}>
        <ConfirmationDialog
          title={toggleLabel}
          description={(product.active ? dictionary.productOverview.deactivateWarning : dictionary.productOverview.activateWarning)
            .replace('{product}', () => product.nameEnglish)}
          cancelLabel={dictionary.cancel}
          confirmLabel={pending ? dictionary.saving : toggleLabel}
          destructive={product.active}
          confirmDisabled={pending}
          onConfirm={toggleActive}
          returnFocus={menuTrigger}
        >
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </ConfirmationDialog>
      </Dialog>
    </>} />
  )
}
