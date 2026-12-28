'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { createStockUnitDefinitionAction, setStockUnitDefinitionArchivedAction } from '@/actions/stock-unit-definitions'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Dictionary, Locale } from '@/lib/localization'
import { pieceDefinition, stockUnitDefinitionSchema, type StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'

import { stockUnitDefinitionName } from './StockUnitDefinitionSelect'

export function StockUnitCatalog({ dictionary, locale, units }: {
  dictionary: Dictionary
  locale: Locale
  units: StockUnitDefinitionSummary[]
}) {
  const copy = dictionary.stock
  const router = useRouter()
  const number = new Intl.NumberFormat(locale)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  function save(action: () => ReturnType<typeof createStockUnitDefinitionAction>, onSaved?: () => void) {
    setError('')
    startTransition(async () => {
      const result = await action()
      if (!result.ok) { setError(result.error); return }
      notifySuccess(dictionary, onSaved ? 'stockUnitCreated' : 'stockUnitUpdated')
      onSaved?.()
      router.refresh()
    })
  }

  function create(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const parsed = stockUnitDefinitionSchema.safeParse({ name: fields.get('name'), pieces: Number(fields.get('pieces')) })
    if (!parsed.success) { setError(copy.invalidUnitDefinition); return }
    save(() => createStockUnitDefinitionAction(parsed.data), () => form.reset())
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>{copy.createUnitDefinition}</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={create} className="grid items-end gap-3 sm:grid-cols-[minmax(12rem,2fr)_minmax(8rem,1fr)_auto]">
            <Label className="grid gap-1.5">{copy.unitName}<Input name="name" required maxLength={60} /></Label>
            <Label className="grid gap-1.5">{copy.piecesPerUnit}<Input name="pieces" type="number" min={1} max={100_000} step={1} required /></Label>
            <Button type="submit" variant="add" disabled={pending}>
              {pending ? dictionary.saving : copy.createUnitDefinition}
            </Button>
          </form>
        </CardContent>
      </Card>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="rounded-xl bg-card p-2">
        <Table>
          <TableHeader><TableRow><TableHead>{copy.unit}</TableHead><TableHead>{copy.piecesPerUnit}</TableHead>
            <TableHead className="text-right">{dictionary.actions}</TableHead></TableRow></TableHeader>
          <TableBody>
            {units.map((unit) => (
              <TableRow key={unit.id}>
                <TableCell className="font-medium">
                  {stockUnitDefinitionName(unit, dictionary)}
                  {unit.archived && <Badge variant="secondary" className="ml-2">{copy.archivedUnit}</Badge>}
                </TableCell>
                <TableCell className="tabular-nums">{number.format(unit.pieces)}</TableCell>
                <TableCell className="text-right">
                  {unit.id !== pieceDefinition.id && <Button type="button" size="sm" variant="outline" disabled={pending}
                    onClick={() => save(() => setStockUnitDefinitionArchivedAction(unit.id, !unit.archived))}>
                    {unit.archived ? copy.restoreUnit : copy.archiveUnit}
                  </Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
