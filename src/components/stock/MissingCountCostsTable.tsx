'use client'

import { toast } from '@/components/ui/sonner'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { correctCountCostsAction } from '@/actions/stock'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { Dialog, DialogTrigger } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDateTime } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatStockRate } from '@/lib/stock-cost-rate'
import { formatMoney } from '@/lib/money'
import { countValue, type MissingCountCostRow } from '@/lib/stock-count-cost'

export function MissingCountCostsTable({ rows, dictionary, market }: {
  rows: MissingCountCostRow[]; dictionary: Dictionary; market: MarketProfile
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const [selected, setSelected] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const [requestIds, setRequestIds] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const eligible = rows.filter(({ price }) => price)
  const chosen = eligible.filter(({ lot }) => selected.includes(lot.id))
  const total = chosen.reduce((sum, { lot, price }) => sum + countValue(price, lot.remainingPieces), 0)

  function confirm() {
    setError('')
    startTransition(async () => {
      const result = await correctCountCostsAction(chosen.map(({ lot, product, price }) => ({
        id: requestIds[lot.id], productId: product.id, movementId: lot.id,
        expectedRemainingPieces: lot.remainingPieces, expectedRemainingCostMinor: lot.remainingCostMinor,
        expectedNewCostMinor: countValue(price, lot.remainingPieces), unitKey: price!.unitKey,
      })), true)
      if (!result.ok) { setError(result.error); return }
      toast.success(dictionary.notifications.costCorrected)
      setOpen(false)
      setSelected([])
      router.refresh()
    })
  }

  if (!rows.length) return <p className="rounded-lg bg-muted/30 p-5 text-muted-foreground text-sm">{copy.noMissingCosts}</p>
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{copy.repairCount.replace('{count}', String(chosen.length))} · {formatMoney(total, market)}</p>
        <Dialog open={open} onOpenChange={(value) => { if (!pending) {
          if (value) setRequestIds(Object.fromEntries(chosen.map(({ lot }) => [lot.id, crypto.randomUUID()])))
          setOpen(value); setError('')
        } }}>
          <DialogTrigger render={<Button variant="success" disabled={!chosen.length} />}>{copy.repairSelected}</DialogTrigger>
          <ConfirmationDialog title={copy.repairSelected} description={copy.confirmRepair}
            cancelLabel={dictionary.cancel} confirmLabel={pending ? dictionary.saving : dictionary.save}
            confirmDisabled={pending} onConfirm={confirm}>
            <p className="text-sm font-medium">{copy.proposedCost} · {formatMoney(total, market)}</p>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </ConfirmationDialog>
        </Dialog>
      </div>
      <Table>
        <TableHeader><TableRow>
          <TableHead><Checkbox aria-label={copy.chooseRows} checked={eligible.length > 0 && chosen.length === eligible.length}
            disabled={!eligible.length || pending} onCheckedChange={(checked) => setSelected(checked ? eligible.map(({ lot }) => lot.id) : [])} /></TableHead>
          <TableHead>{dictionary.products}</TableHead><TableHead>{dictionary.date}</TableHead>
          <TableHead className="text-right">{copy.remainingPieces}</TableHead>
          <TableHead>{copy.suggestedCost}</TableHead>
          <TableHead className="text-right">{copy.proposedCost}</TableHead>
        </TableRow></TableHeader>
        <TableBody>{rows.map(({ lot, product, price }) => (
          <TableRow key={lot.id}>
            <TableCell><Checkbox aria-label={product.nameEnglish + ' ' + lot.postedAt} disabled={!price || pending}
              checked={selected.includes(lot.id)} onCheckedChange={(checked) => setSelected((current) =>
                checked ? [...current, lot.id] : current.filter((id) => id !== lot.id))} /></TableCell>
            <TableCell><Link className="font-medium underline underline-offset-4" href={`/stock/products/${product.id}`}>{product.nameEnglish}</Link>
              {lot.note && <p className="text-xs text-muted-foreground">{lot.note}</p>}</TableCell>
            <TableCell>{formatMarketDateTime(lot.postedAt, market, market.locale)}</TableCell>
            <TableCell className="text-right">{lot.remainingPieces}</TableCell>
            <TableCell>{price ? `${formatStockRate(price.amountMinor, price.amountSubminor, market, market.locale)} / ${price.unitName}` : copy.noSuggestedCost}</TableCell>
            <TableCell className="text-right font-medium">{price ? formatMoney(countValue(price, lot.remainingPieces), market) : '—'}</TableCell>
          </TableRow>
        ))}</TableBody>
      </Table>
    </section>
  )
}
